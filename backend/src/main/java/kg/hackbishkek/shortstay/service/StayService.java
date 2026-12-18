package kg.hackbishkek.shortstay.service;

import kg.hackbishkek.shortstay.model.Booking;
import kg.hackbishkek.shortstay.model.BookingRequest;
import kg.hackbishkek.shortstay.model.BookingStatus;
import kg.hackbishkek.shortstay.model.BookingView;
import kg.hackbishkek.shortstay.model.CalendarDay;
import kg.hackbishkek.shortstay.model.Listing;
import kg.hackbishkek.shortstay.model.ListingCard;
import kg.hackbishkek.shortstay.model.Quote;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

import java.security.SecureRandom;
import java.time.DayOfWeek;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Вся логика MVP. Состояние сохраняется в БД.
 *
 * Ночь занята, если хозяин закрыл её сам ИЛИ на неё есть активная заявка (PENDING / CONFIRMED).
 * Поэтому при отклонении, истечении или отмене даты освобождаются автоматически.
 *
 * Все публичные методы synchronized: нагрузка маленькая, зато двойной брони точно не будет.
 */
@Service
public class StayService {

    public static final ZoneId BISHKEK = ZoneId.of("Asia/Bishkek");
    private static final int MAX_NIGHTS = 30;
    private static final int MAX_PENDING_PER_PHONE = 2;
    private static final String CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

    private final BookingNotifier notifier;
    private final Duration ttl;
    private final SecureRandom random = new SecureRandom();

    private final Map<Long, Listing> listings = new LinkedHashMap<>();
    private final Map<Long, String> addresses = new HashMap<>();   // показываем только после подтверждения
    private final Map<Long, String> hostPhones = new HashMap<>();  // показываем только после подтверждения
    private final Map<Long, Set<LocalDate>> hostBlocked = new HashMap<>();
    private final Map<String, Booking> bookings = new LinkedHashMap<>();

    /** ttl-minutes = сколько ждём ответа хозяина. В демо ставим 2, в описании продукта — 60. */
    public StayService(BookingNotifier notifier,
                       @Value("${app.booking.ttl-minutes:60}") long ttlMinutes) {
        this.notifier = notifier;
        this.ttl = Duration.ofMinutes(ttlMinutes);
        seed();
    }

    // =====================================================================
    // Гость: поиск, календарь, цена
    // =====================================================================

    public synchronized List<ListingCard> search(LocalDate checkIn, LocalDate checkOut, Integer guests,
                                                 Boolean docs, Boolean workspace, Double maxKm,
                                                 Integer maxPrice, Boolean onlyAvailable, String sort) {
        return search(checkIn, checkOut, guests, docs, workspace, maxKm, null, maxPrice, onlyAvailable, sort);
    }

    public synchronized List<ListingCard> search(LocalDate checkIn, LocalDate checkOut, Integer guests,
                                                 Boolean docs, Boolean workspace, Double maxKm,
                                                 Integer minPrice, Integer maxPrice, Boolean onlyAvailable, String sort) {
        expireOverdue();
        boolean hasDates = checkIn != null && checkOut != null;
        if (hasDates) {
            validateStay(checkIn, checkOut);
        }
        List<ListingCard> result = new ArrayList<>();
        for (Listing l : listings.values()) {
            if (!visible(l.id())) continue;
            if (guests != null && guests > l.maxGuests()) continue;
            if (Boolean.TRUE.equals(docs) && !l.docsForAccounting()) continue;
            if (Boolean.TRUE.equals(workspace) && !l.workspace()) continue;
            if (maxKm != null && l.distanceKm() > maxKm) continue;
            if (!hasDates && minPrice != null && l.weekdayPrice() < minPrice) continue;
            if (!hasDates && maxPrice != null && l.weekdayPrice() > maxPrice) continue;
            if (!hasDates) {
                result.add(new ListingCard(l, null, null, null));
                continue;
            }
            Quote q = quoteFor(l, checkIn, checkOut);
            if (minPrice!=null && q.breakdown().stream().anyMatch(n->n.price()<minPrice)) continue;
            if (maxPrice!=null && q.breakdown().stream().anyMatch(n->n.price()>maxPrice)) continue;
            // по умолчанию при выбранных датах показываем только свободные
            if (!q.available() && !Boolean.FALSE.equals(onlyAvailable)) continue;
            result.add(new ListingCard(l, q.available(), q.nights(), q.total()));
        }
        Comparator<ListingCard> byPrice = Comparator.comparingInt(c ->
                c.total() != null ? c.total() : c.listing().weekdayPrice());
        if ("distance".equals(sort)) {
            result.sort(Comparator.comparingDouble(c -> c.listing().distanceKm()));
        } else if ("price".equals(sort)) {
            result.sort(byPrice);
        }
        return result;
    }

    public synchronized Listing listing(long id) {
        Listing l = listings.get(id);
        if (l == null || !visible(id)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Объявление не найдено: " + id);
        }
        return l;
    }

    /** Ночи [from, to) с ценой и занятостью — для календаря с ценой под датой. */
    public synchronized List<CalendarDay> calendar(long listingId, LocalDate from, LocalDate to) {
        expireOverdue();
        Listing l = listing(listingId);
        if (from == null || to == null || !to.isAfter(from) || from.plusDays(92).isBefore(to)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Период календаря: от 1 до 92 дней");
        }
        List<CalendarDay> days = new ArrayList<>();
        for (LocalDate d = from; d.isBefore(to); d = d.plusDays(1)) {
            days.add(new CalendarDay(d, priceFor(l, d), isWeekend(d), isBusy(listingId, d)));
        }
        return days;
    }

    public synchronized Quote quote(long listingId, LocalDate checkIn, LocalDate checkOut) {
        expireOverdue();
        validateStay(checkIn, checkOut);
        return quoteFor(listing(listingId), checkIn, checkOut);
    }

    // =====================================================================
    // Гость: заявка и её статус
    // =====================================================================

    public synchronized Booking createBooking(BookingRequest r) {
        expireOverdue();
        Listing l = listing(r.listingId());
        validateStay(r.checkIn(), r.checkOut());

        int guests = r.guests() == null ? 1 : r.guests();
        if (guests < 1 || guests > l.maxGuests()) {
            throw bad("Гостей: от 1 до " + l.maxGuests());
        }
        String name = clean(r.guestName());
        if (name.length() < 2 || name.length() > 60) {
            throw bad("Укажите имя (2–60 символов)");
        }
        String phone = normalizePhone(r.guestPhone());
        String comment = clean(r.comment());
        if (comment.length() > 300) {
            throw bad("Комментарий до 300 символов");
        }
        long pendingByPhone = bookings.values().stream()
                .filter(b -> waiting(b) && b.guestPhone().equals(phone))
                .count();
        if (pendingByPhone >= MAX_PENDING_PER_PHONE) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,
                    "У вас уже " + MAX_PENDING_PER_PHONE + " заявки ждут ответа. Дождитесь ответа или отмените одну");
        }

        Quote q = quoteFor(l, r.checkIn(), r.checkOut());
        if (!q.available()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Эти даты уже заняты — выберите другие");
        }
        Instant now = Instant.now();
        Booking b = new Booking(newCode(), l.id(), r.checkIn(), r.checkOut(), q.nights(), guests,
                name, phone, comment, Boolean.TRUE.equals(r.needDocs()), q.total(),
                BookingStatus.PENDING, now, now.plus(ttl));
        payments.put(b.id(), new Settlement(q.percent(), (int)Math.round(q.total()*q.percent()/100.0), "NONE", null));
        bookings.put(b.id(), b);
        notifier.newBooking(b, l);
        return b;
    }

    public synchronized BookingView view(String bookingId) {
        expireOverdue();
        Booking b = booking(bookingId);
        Listing l = listings.get(b.listingId());
        boolean confirmed = b.status() == BookingStatus.CONFIRMED && l.imported()==null;
        long secondsLeft = waiting(b)
                ? Math.max(0, Duration.between(Instant.now(), b.expiresAt()).getSeconds()) : 0;
        return new BookingView(b.id(), b.status(), secondsLeft, b,
                new ListingCard(l, null, b.nights(), b.totalPrice()),
                confirmed ? addresses.get(l.id()) : null,
                confirmed ? hostPhones.get(l.id()) : null,
                confirmed ? homes.get(l.id()).place.name() : null,
                sameParticipant(b), settlement(b));
    }

    /** Похожие свободные варианты на те же даты — когда хозяин отклонил или не ответил. */
    public synchronized List<ListingCard> similar(String bookingId, int limit) {
        expireOverdue();
        Booking b = booking(bookingId);
        Listing original = listings.get(b.listingId());
        return search(b.checkIn(), b.checkOut(), b.guests(), b.needDocs() ? true : null,
                null, null, null, true, null).stream()
                .filter(c -> c.listing().id() != original.id())
                .filter(c -> !Long.valueOf(homes.get(c.listing().id()).owner()).equals(guestsByCode.get(b.id())))
                .filter(c -> km(original,c.listing()) <= 4)
                .sorted(Comparator.comparing((ListingCard c) -> !original.district().equalsIgnoreCase(c.listing().district()))
                    .thenComparingDouble(c -> km(original,c.listing()))
                    .thenComparingInt(c -> Math.abs(c.total()-b.totalPrice())))
                .limit(limit)
                .toList();
    }

    public synchronized Booking cancelByGuest(String bookingId) {
        expireOverdue();
        Booking b = booking(bookingId);
        if (b.status()==BookingStatus.CONFIRMED) {
            Settlement payment = settlement(b);
            if ("DISPUTED".equals(payment.state())) throw bad("Выплата приостановлена до решения по спору");
            if (payment.arrived()!=null) throw bad("Заселение уже подтверждено");
            boolean late = LocalDate.now(BISHKEK).isAfter(b.checkIn().minusDays(2));
            if ("HELD".equals(payment.state())) {
                payments.put(b.id(),new Settlement(payment.percent(), payment.amount(), late?"FORFEITED":"REFUNDED", null));
            } else if (late)
                throw bad("Отмена возможна не позднее чем за два календарных дня до заезда (Бишкек)");
        } else if (!waiting(b)) {
            throw bad("Эту бронь уже нельзя отменить");
        }
        Booking updated = save(b.withStatus(BookingStatus.CANCELLED));
        notifier.cancelledByGuest(updated, listing(b.listingId()));
        return updated;
    }

    // =====================================================================
    // Хозяин
    // =====================================================================

    public synchronized List<Booking> bookingsFor(long listingId) {
        expireOverdue();
        listing(listingId);
        return bookings.values().stream()
                .filter(b -> b.listingId() == listingId)
                .sorted(Comparator.comparing(Booking::createdAt).reversed())
                .toList();
    }

    public synchronized Booking confirm(String bookingId) {
        return decide(bookingId, BookingStatus.CONFIRMED);
    }

    public synchronized Booking decline(String bookingId) {
        return decide(bookingId, BookingStatus.DECLINED);
    }

    private Booking decide(String bookingId, BookingStatus newStatus) {
        expireOverdue();
        Booking b = booking(bookingId);
        if (b.status() == BookingStatus.EXPIRED) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Заявка уже истекла — даты освобождены");
        }
        if (b.status() != BookingStatus.PENDING) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Заявка уже обработана: " + b.status());
        }
        if(newStatus==BookingStatus.CONFIRMED && settlement(b).amount()>0) {
            return save(new Booking(b.id(), b.listingId(), b.checkIn(), b.checkOut(), b.nights(), b.guests(),
                    b.guestName(), b.guestPhone(), b.comment(), b.needDocs(), b.totalPrice(),
                    BookingStatus.AWAITING_PAYMENT, b.createdAt(), Instant.now().plus(Duration.ofMinutes(15))));
        }
        return save(b.withStatus(newStatus));
    }

    /** Хозяин закрывает ночи [from, to) — бронь пришла по телефону/WhatsApp. */
    public synchronized void block(long listingId, LocalDate from, LocalDate to) {
        listing(listingId);
        validateRange(from, to);
        Set<LocalDate> set = hostBlocked.get(listingId);
        for (LocalDate d = from; d.isBefore(to); d = d.plusDays(1)) {
            set.add(d);
        }
        persist();
    }

    /** Хозяин открывает ночи [from, to). Ночи под активными заявками остаются занятыми. */
    public synchronized void unblock(long listingId, LocalDate from, LocalDate to) {
        listing(listingId);
        validateRange(from, to);
        Set<LocalDate> set = hostBlocked.get(listingId);
        for (LocalDate d = from; d.isBefore(to); d = d.plusDays(1)) {
            set.remove(d);
        }
        persist();
    }

    public synchronized Listing updatePrices(long listingId, Integer weekday, Integer weekend, Integer percent) {
        Listing l = listing(listingId);
        int wd = weekday == null ? l.weekdayPrice() : weekday;
        int we = weekend == null ? l.weekendPrice() : weekend;
        if (wd < 300 || wd > 100_000 || we < 300 || we > 100_000) {
            throw bad("Цена должна быть от 300 до 100 000 сом");
        }
        Listing updated = new Listing(l.id(), l.title(), l.district(), l.rooms(), l.maxGuests(), wd, we,
                l.docsForAccounting(), l.workspace(), l.distanceKm(), l.walkMinutes(), l.hostName(),
                l.photos(), l.amenities(), l.profile(), l.imported());
        if(percent!=null) {
            if(percent<0 || percent>100) throw bad("Предоплата от 0 до 100%");
            rates.put(l.id(), percent);
        }
        listings.put(l.id(), updated);
        persist();
        return updated;
    }

    // =====================================================================
    // Таймер
    // =====================================================================

    /** Каждые 10 секунд: заявки без ответа хозяина истекают, даты освобождаются. */
    @Scheduled(fixedDelay = 10_000)
    public synchronized void expireOverdue() {
        Instant now = Instant.now();
        for (Booking b : List.copyOf(bookings.values())) {
            if (waiting(b) && now.isAfter(b.expiresAt())) {
                Booking expired = save(b.withStatus(BookingStatus.EXPIRED));
                notifier.expired(expired, listings.get(b.listingId()));
            }
        }
    }

    // =====================================================================
    // Внутреннее
    // =====================================================================

    private Quote quoteFor(Listing l, LocalDate checkIn, LocalDate checkOut) {
        List<Quote.NightPrice> breakdown = new ArrayList<>();
        int total = 0;
        boolean available = true;
        for (LocalDate d = checkIn; d.isBefore(checkOut); d = d.plusDays(1)) {
            int p = priceFor(l, d);
            breakdown.add(new Quote.NightPrice(d, p, isWeekend(d)));
            total += p;
            if (isBusy(l.id(), d)) {
                available = false;
            }
        }
        return new Quote(l.id(), checkIn, checkOut, breakdown.size(), breakdown, total, available, rates.getOrDefault(l.id(),0));
    }

    private boolean isBusy(long listingId, LocalDate night) {
        if (hostBlocked.get(listingId).contains(night)) {
            return true;
        }
        for (Booking b : bookings.values()) {
            boolean active = waiting(b) || b.status() == BookingStatus.CONFIRMED;
            if (active && b.listingId() == listingId
                    && !night.isBefore(b.checkIn()) && night.isBefore(b.checkOut())) {
                return true;
            }
        }
        return false;
    }

    /** Ночь с пятницы на субботу и с субботы на воскресенье — по цене выходных. */
    static boolean isWeekend(LocalDate night) {
        DayOfWeek d = night.getDayOfWeek();
        return d == DayOfWeek.FRIDAY || d == DayOfWeek.SATURDAY;
    }

    static int priceFor(Listing l, LocalDate night) {
        return isWeekend(night) ? l.weekendPrice() : l.weekdayPrice();
    }

    private Booking booking(String id) {
        Booking b = id == null ? null : bookings.get(id.trim().toUpperCase());
        if (b == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Заявка не найдена");
        }
        return b;
    }

    private Booking save(Booking b) {
        notifyStatus(b);
        bookings.put(b.id(), b);
        persist();
        return b;
    }

    private String newCode() {
        String code;
        do {
            StringBuilder sb = new StringBuilder();
            for (int i = 0; i < 6; i++) {
                sb.append(CODE_ALPHABET.charAt(random.nextInt(CODE_ALPHABET.length())));
            }
            code = sb.toString();
        } while (bookings.containsKey(code));
        return code;
    }

    private static void validateStay(LocalDate checkIn, LocalDate checkOut) {
        validateRange(checkIn, checkOut);
        if (checkIn.isBefore(LocalDate.now(BISHKEK))) {
            throw bad("Дата заезда уже прошла");
        }
    }

    private static void validateRange(LocalDate from, LocalDate to) {
        if (from == null || to == null || !to.isAfter(from)) {
            throw bad("Дата выезда должна быть позже даты заезда");
        }
        if (from.plusDays(MAX_NIGHTS).isBefore(to)) {
            throw bad("Максимум " + MAX_NIGHTS + " ночей");
        }
    }

    /** Принимает 0700123456, 700123456, +996 700 123 456 → +996700123456. */
    static String normalizePhone(String raw) {
        String digits = raw == null ? "" : raw.replaceAll("\\D", "");
        if (digits.startsWith("996")) digits = digits.substring(3);
        if (digits.startsWith("0")) digits = digits.substring(1);
        if (!digits.matches("[2579]\\d{8}")) {
            throw bad("Телефон в формате +996 XXX XXX XXX");
        }
        return "+996" + digits;
    }

    private static String clean(String s) {
        return s == null ? "" : s.replaceAll("[\\p{Cntrl}<>]", "").trim();
    }

    private static ResponseStatusException bad(String message) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, message);
    }

    // =====================================================================
    // Демо-данные: 14 квартир в Бишкеке
    // =====================================================================

    private void seed() {
        add(1, "1 комната, Джал мкр, рядом с БЦ «Ала-Тоо», Wi‑Fi, рабочий стол", "Джал", 1, 2, 2500, 3000,
                true, true, 1.2, 15, "Азамат", "мкр Джал-29, д. 12, кв. 45, код 45К", "+996 700 111 201");
        add(2, "2 комнаты, Золотой квадрат, бульвар Эркиндик", "Центр", 2, 4, 3000, 3500,
                true, true, 0.8, 10, "Айгуль", "бул. Эркиндик 35, кв. 12", "+996 700 111 202");
        add(3, "Студия, 7 мкр, стиральная машина, парковка", "7 мкр", 1, 2, 2200, 2500,
                false, false, 3.4, 40, "Нурлан", "7 мкр, д. 18, кв. 30", "+996 700 111 203");
        add(4, "1 комната, Рабочий городок, ул. Садырбаева", "Рабочий городок", 1, 2, 2800, 3000,
                true, true, 2.1, 25, "Бакыт", "ул. Садырбаева 147, кв. 8", "+996 700 111 204");
        add(5, "1 комната, Джал мкр, тихий двор", "Джал", 1, 3, 2700, 3000,
                true, false, 1.5, 18, "Жылдыз", "мкр Джал-23, д. 7, кв. 19", "+996 700 111 205");
        add(6, "Студия, 12 мкр, Wi‑Fi", "12 мкр", 1, 2, 2400, 2800,
                false, true, 4.0, 45, "Эрлан", "12 мкр, д. 4, кв. 51", "+996 700 111 206");
        add(7, "1 комната, Ала-Арча, новый дом", "Ала-Арча", 1, 2, 2900, 3200,
                true, true, 2.6, 30, "Мээрим", "ул. Ахунбаева 98, кв. 77", "+996 700 111 207");
        add(8, "2 комнаты, Центр, у Филармонии", "Центр", 2, 4, 3100, 3400,
                true, true, 1.0, 12, "Тимур", "пр. Чуй 251, кв. 14", "+996 700 111 208");
        add(9, "Студия, Асанбай, рядом АУЦА", "Асанбай", 1, 2, 2300, 2600,
                false, true, 3.0, 35, "Динара", "мкр Асанбай, д. 21, кв. 3", "+996 700 111 209");
        add(10, "1 комната, Восток-5, балкон", "Восток-5", 1, 2, 2600, 2900,
                true, false, 4.5, 50, "Улан", "мкр Восток-5, д. 9, кв. 60", "+996 700 111 210");
        add(11, "1 комната, Филармония, кондиционер", "Центр", 1, 2, 3000, 3500,
                true, true, 0.9, 11, "Аида", "ул. Логвиненко 19, кв. 5", "+996 700 111 211");
        add(12, "2 комнаты, Бишкек Парк, для семьи", "Центр", 2, 5, 3800, 4500,
                false, false, 1.8, 22, "Руслан", "ул. Киевская 148, кв. 90", "+996 700 111 212");
        add(13, "1 комната, Политех, недорого", "Политех", 1, 2, 2000, 2300,
                false, false, 2.9, 33, "Гульмира", "ул. Сухомлинова 4, кв. 21", "+996 700 111 213");
        add(14, "2 комнаты, Асанбай, кухня-гостиная", "Асанбай", 2, 4, 3500, 4000,
                true, true, 3.2, 38, "Канат", "мкр Асанбай, д. 50, кв. 112", "+996 700 111 214");

        // Чтобы календари не были пустыми: хозяева уже закрыли часть ночей
        LocalDate t = LocalDate.now(BISHKEK);
        int[][] demo = {{1, 2, 4}, {1, 12, 14}, {2, 1, 3}, {3, 5, 8}, {4, 3, 5}, {5, 9, 11}, {6, 0, 2},
                {7, 6, 7}, {8, 2, 6}, {9, 10, 13}, {10, 4, 5}, {11, 1, 2}, {12, 7, 9}, {13, 3, 6}, {14, 11, 12}};
        for (int[] d : demo) {
            hostBlocked.get((long) d[0]).addAll(range(t.plusDays(d[1]), t.plusDays(d[2])));
        }
    }

    private void add(long id, String title, String district, int rooms, int maxGuests, int weekday, int weekend,
                     boolean docs, boolean workspace, double km, int walk, String host,
                     String address, String hostPhone) {
        var place=GeoService.samples.get((int)id-1);
        homes.put(id,new Home(-1,place,address.substring(address.indexOf("кв."))));
        km=Math.round(Math.hypot((place.lat()-42.875)*111,(place.lon()-74.604)*81)*10)/10d;
        walk=(int)Math.ceil(km*13);
        List<String> photos = List.of("/flats/"+(id%7)+".jpg","/flats/"+((id+1)%7)+".jpg","/flats/"+((id+2)%7)+".jpg");
        List<String> amenities = new ArrayList<>(List.of("Wi‑Fi", "Постельное бельё", "Стиральная машина"));
        if (workspace) amenities.add("Рабочий стол и стул");
        if (docs) amenities.add("Чек и акт для бухгалтерии");
        listings.put(id, new Listing(id, title, district, rooms, maxGuests, weekday, weekend, docs, workspace,
                km, walk, host, photos, List.copyOf(amenities), null, null));
        addresses.put(id, address);
        hostPhones.put(id, hostPhone);
        hostBlocked.put(id, new HashSet<>());
    }

    private static List<LocalDate> range(LocalDate from, LocalDate to) {
        List<LocalDate> list = new ArrayList<>();
        for (LocalDate d = from; d.isBefore(to); d = d.plusDays(1)) list.add(d);
        return list;
    }

    public record Home(long owner, GeoService.Place place, String details, boolean hidden, boolean deleted) {
        Home(long owner, GeoService.Place place, String details) {
            this(owner, place, details, false, false);
        }
    }
    public record Attachment(String id, String name, String type, int size) {}
    public record Line(boolean host, String text, Instant time, Attachment file) {}
    public record Conversation(String code, ChatInfo room, BookingStatus status, Line last, Instant updated) {}
    private static final Set<String> REVIEW_TAGS = Set.of("clean", "photo", "wifi", "desk", "docs", "fast", "quiet");
    public record Review(int stars, String text, long listingId, Set<String> tags) {
        public Review(int stars, String text, long listingId) { this(stars, text, listingId, Set.of()); }
        public Review { tags = tags == null ? Set.of() : Set.copyOf(tags); }
    }
    public record GuestReview(int stars, String text, Set<String> tags, String name, String month, int nights) {}
    public record Edit(Long id, String title, String district, int rooms, int maxGuests,
                       int weekdayPrice, int weekendPrice, boolean docsForAccounting, boolean workspace,
                       String placeId, String details, String photo, List<String> amenities, Listing.Profile profile, Double percent) {}

    private void validateProfile(Listing.Profile p) {
        if (p == null) return;
        if (p.area()!=null && (p.area()<1 || p.area()>10000) ||
            p.deposit()!=null && (p.deposit()<0 || p.deposit()>10000000) ||
            clean(p.beds()).length()>100 || clean(p.floor()).length()>30 || clean(p.view()).length()>100 ||
            clean(p.description()).length()>1000 || clean(p.rules()).length()>1000)
            throw bad("Проверьте характеристики квартиры и правила");
        for (String time : List.of(clean(p.checkIn()), clean(p.checkOut())))
            if (!time.isEmpty() && !time.matches("([01][0-9]|2[0-3]):[0-5][0-9]"))
                throw bad("Проверьте время заезда и выезда");
    }
    public record Notice(long id, String kind, String code, long listingId, String title, String detail,
                         boolean host, Instant time, boolean read) {
        Notice asRead() {
            return new Notice(id, kind, code, listingId, title, detail, host, time, true);
        }
    }
    private final Map<Long,List<Notice>> inboxes = new HashMap<>();

    // Изменяем вместе с заявкой или сообщением под одной блокировкой и сохраняем одним снимком.
    private void notifyUser(long user, Booking b, boolean host, String kind, String title, String detail) {
        var inbox = inboxes.computeIfAbsent(user, ignored -> new ArrayList<>());
        long next = inbox.isEmpty() ? 1 : inbox.get(0).id() + 1;
        inbox.add(0, new Notice(next, kind, b.id(), b.listingId(), title, detail, host, Instant.now(), false));
        if (inbox.size() > 100) inbox.remove(inbox.size()-1);
    }

    private void notifyStatus(Booking b) {
        Long guest = guestsByCode.get(b.id());
        if (guest == null) return;
        String guestTitle = switch (b.status()) {
            case AWAITING_PAYMENT -> "Одобрено · внесите демо-предоплату";
            case PENDING -> "Заявка отправлена";
            case CONFIRMED -> "Хозяин подтвердил бронь";
            case DECLINED -> "Хозяин отклонил заявку";
            case EXPIRED -> "Хозяин не ответил вовремя";
            case CANCELLED -> "Вы отменили заявку";
        };
        String hostTitle = switch (b.status()) {
            case AWAITING_PAYMENT -> "Заявка одобрена · ждём предоплату";
            case PENDING -> "Новая заявка от гостя";
            case CONFIRMED -> "Вы подтвердили бронь";
            case DECLINED -> "Вы отклонили заявку";
            case EXPIRED -> "Время ответа истекло, даты свободны";
            case CANCELLED -> "Гость отменил заявку";
        };
        String detail = listings.get(b.listingId()).title();
        if(b.status()==BookingStatus.EXPIRED) guestTitle="Срок заявки истёк";
        if(b.status()==BookingStatus.CANCELLED && "REFUNDED".equals(settlement(b).state())) guestTitle="Предоплата возвращена";
        if(b.status()==BookingStatus.CANCELLED && "FORFEITED".equals(settlement(b).state())) guestTitle="Поздняя отмена · предоплата хозяину";
        notifyUser(guest, b, false, b.status().name(), guestTitle, detail);
        notifyUser(homes.get(b.listingId()).owner, b, true, b.status().name(), hostTitle, detail);
    }

    public synchronized List<Notice> notifications(long user) {
        expireOverdue();
        return List.copyOf(inboxes.getOrDefault(user, List.of()));
    }

    public synchronized List<Notice> markRead(long user, Set<Long> ids) {
        var inbox = inboxes.get(user);
        if (inbox == null) return List.of();
        boolean changed = false;
        for (int i=0; i<inbox.size(); i++) {
            Notice n = inbox.get(i);
            if (!n.read && ids.contains(n.id)) {
                inbox.set(i,n.asRead());
                changed = true;
            }
        }
        if (changed) persist();
        return List.copyOf(inbox);
    }

    private final Map<Long,Integer> rates = new HashMap<>();
    private final Map<String,Settlement> payments = new HashMap<>();
    private final Map<String,Feedback> feedback = new HashMap<>();
    public record Settlement(int percent, int amount, String state, Instant arrived) {}
    public record Feedback(int stars, String text) {}
    public record Reputation(boolean reviewed, List<Feedback> reviews) {}

    private boolean waiting(Booking b) {
        return b.status()==BookingStatus.PENDING || b.status()==BookingStatus.AWAITING_PAYMENT;
    }

    private Settlement settlement(Booking b) {
        return payments.getOrDefault(b.id(), new Settlement(0,0,"NONE",null));
    }

    private double km(Listing a, Listing b) {
        var from=homes.get(a.id()).place();
        var to=homes.get(b.id()).place();
        if(from==null || to==null || (b.imported()!=null && "city".equals(b.imported().area()))) return Double.POSITIVE_INFINITY;
        return Math.hypot((from.lat()-to.lat())*111, (from.lon()-to.lon())*81.5);
    }

    // Only models the lifecycle of a hold. No account or payment credentials.
    public synchronized Settlement settle(String code, long user, boolean arrival) {
        guest(code,user);
        expireOverdue();
        Booking b=booking(code);
        require(!sameParticipant(b));
        Settlement before=settlement(b);
        if (!arrival) {
            if(b.status()!=BookingStatus.AWAITING_PAYMENT || before.amount()<=0) throw bad("Платёж уже обработан или недоступен");
            payments.put(code,new Settlement(before.percent(),before.amount(),"HELD",null));
            save(b.withStatus(BookingStatus.CONFIRMED));
        } else {
            if(b.status()!=BookingStatus.CONFIRMED || before.arrived()!=null) throw bad("Заселение недоступно");
            if(before.amount()>0 && !"HELD".equals(before.state())) throw bad("Нет резерва");
            payments.put(code,new Settlement(before.percent(),before.amount(),before.amount()>0?"RELEASED":"NONE",Instant.now()));
            String title=listings.get(b.listingId()).title();
            notifyUser(user,b,false,"ARRIVED","Заселение подтверждено",title);
            notifyUser(homes.get(b.listingId()).owner(),b,true,"ARRIVED","Гость подтвердил заселение",title);
            persist();
        }
        return payments.get(code);
    }

    public synchronized void dispute(String code,long uid,String reason,boolean resolve) {
        guest(code,uid);
        Booking b=booking(code);
        Settlement p=settlement(b);
        if(b.status()!=BookingStatus.CONFIRMED || !p.state().equals(resolve?"DISPUTED":"HELD")) throw bad("Операция недоступна");
        if(!resolve && (clean(reason).isEmpty() || reason.length()>500)) throw bad("Опишите проблему до 500 символов");
        payments.put(code,new Settlement(p.percent(),p.amount(),resolve?"REFUNDED":"DISPUTED",null));
        String event=resolve?"Демо · возврат по спору":"Спор · выплата заморожена";
        notifyUser(uid,b,false,"DISPUTE",event,listings.get(b.listingId()).title());
        notifyUser(homes.get(b.listingId()).owner(),b,true,"DISPUTE",event,listings.get(b.listingId()).title());
        if(resolve) save(b.withStatus(BookingStatus.CANCELLED));
        else {
            chats.computeIfAbsent(code,k->new ArrayList<>()).add(new Line(false,"Проблема при заселении · "+clean(reason),Instant.now(),null));
            persist();
        }
    }

    public synchronized Feedback rateGuest(String code,long user,Feedback input) {
        host(code,user);
        Booking b=booking(code);
        require(!sameParticipant(b));
        if(b.status()!=BookingStatus.CONFIRMED || settlement(b).arrived()==null || feedback.containsKey(code))
            throw bad("После заселения доступен один отзыв");
        String text=clean(input.text());
        if(input.stars()<1 || input.stars()>5 || text.isBlank() || text.length()>500) throw bad("Укажите 1–5 звёзд и комментарий до 500 символов");
        Feedback value=new Feedback(input.stars(),text);
        feedback.put(code,value);
        persist();
        return value;
    }

    public synchronized Map<String,Reputation> ratings(long user) {
        Map<Long,List<Feedback>> byGuest=new HashMap<>();
        feedback.forEach((id,value)->byGuest.computeIfAbsent(guestsByCode.get(id), k->new ArrayList<>()).add(value));
        Map<String,Reputation> result=new HashMap<>();
        for(Booking b:bookings.values()) {
            if(homes.get(b.listingId()).owner()!=user || sameParticipant(b)) continue;
            result.put(b.id(),new Reputation(feedback.containsKey(b.id()),byGuest.getOrDefault(guestsByCode.get(b.id()),List.of())));
        }
        return result;
    }


    private record State(Map<Long,Listing> listings, Map<Long,String> addresses, Map<Long,String> phones,
                         Map<Long,Set<LocalDate>> blocks, Map<String,Booking> bookings, Map<Long,Home> homes,
                         Map<String,Long> guests, Map<String,List<Line>> chats, Map<String,Review> reviews, Map<Long,List<Notice>> inboxes, Map<Long,Integer> rates, Map<String,Settlement> payments, Map<String,Feedback> feedback) {}
    private final Map<Long,Home> homes=new HashMap<>();
    private final Map<String,Long> guestsByCode=new HashMap<>();
    private final Map<String,List<Line>> chats=new HashMap<>();
    private final Map<String,Review> reviews=new LinkedHashMap<>();
    private org.springframework.jdbc.core.JdbcTemplate db;
    private com.fasterxml.jackson.databind.ObjectMapper json;
    private String snapshot;
    private String prefix="";
    private String photoBase="/api/listings/";

    // Public role switching must never grant access to normal reservations or files.
    public synchronized StayService demoWorkspace(long ownerId) {
        var copy=new StayService(notifier,ttl.toMinutes());
        copy.prefix="trial_";
        copy.photoBase="/api/trial/listings/";
        copy.initStore(db,json,true);
        if(copy.homes.get(13L).owner()==-1L) copy.rates.put(13L,rates.getOrDefault(13L,20));
        copy.assignSeedHomes(ownerId);
        copy.importCatalog(ownerId);
        return copy;
    }


    // Один экземпляр приложения. Снимок сохраняется под той же блокировкой, что и бронь.
    void initStore(org.springframework.jdbc.core.JdbcTemplate jdbc, com.fasterxml.jackson.databind.ObjectMapper mapper,
                   @Value("${app.demo:false}") boolean demo) {
        db=jdbc;
        json=mapper;
        db.execute("create table if not exists "+prefix+"stay_state (id integer primary key, payload text not null)");
        db.execute("create table if not exists "+prefix+"stay_favorites (uid bigint, listing_id bigint, added bigint not null, primary key(uid,listing_id))");
        db.execute("create table if not exists "+prefix+"listing_photos (id varchar(36) primary key, listing_id bigint not null, content bytea not null)");
        db.execute("create table if not exists "+prefix+"stay_files (id varchar(36) primary key, booking_id varchar(32) not null, content bytea not null)");
        var rows=db.queryForList("select payload from "+prefix+"stay_state where id=1",String.class);
        if(!rows.isEmpty()){
            snapshot=rows.get(0);
            restore(snapshot);
        } else {
            if(!demo) clearState();
            else {
                homes.put(4L,new Home(-1,null,""));
                addresses.remove(4L);
                homes.put(14L,new Home(-1,null,""));
                addresses.remove(14L);
            }
            snapshot=serialize();
            db.update("insert into "+prefix+"stay_state(id,payload) values (1,?)",snapshot);
        }
    }
    @org.springframework.beans.factory.annotation.Autowired
    void initialize(org.springframework.jdbc.core.JdbcTemplate jdbc, com.fasterxml.jackson.databind.ObjectMapper mapper,
                    @Value("${app.demo:false}") boolean demo,
                    @Value("${DEMO_OWNER_EMAIL:}") String email,
                    kg.hackbishkek.shortstay.repository.UserRepository users) {
        initStore(jdbc, mapper, demo);
        if (demo && !email.isBlank()) assignDemoHomes(email, users);
        if (demo && !email.isBlank()) {
            var account = users.findByEmailIgnoreCase(email.trim());
            if (account.isPresent()) importCatalog(account.get().getId());
            else org.slf4j.LoggerFactory.getLogger(StayService.class).warn("Demo catalog owner not found");
        }
    }

    // Не перезаписываем изменения владельца, блокировки, скрытые и удалённые объявления.
    synchronized void importCatalog(long ownerId) {
        int added = 0;
        for (var item : DemoCatalog.read(json)) {
            Listing listing = item.listing();
            long id = listing.id();
            if (listings.containsKey(id)) continue;
            listings.put(id, listing);
            homes.put(id, new Home(ownerId, item.place(), ""));
            addresses.put(id, item.place().name());
            hostBlocked.put(id, new HashSet<>());
            added++;
        }
        if (added > 0) persist();
        org.slf4j.LoggerFactory.getLogger(StayService.class).info("Demo catalog: {} added", added);
    }

    private void assignDemoHomes(String email,
                         kg.hackbishkek.shortstay.repository.UserRepository users) {

        var log = org.slf4j.LoggerFactory.getLogger(StayService.class);
        var account = users.findByEmailIgnoreCase(email.trim());
        if (account.isEmpty()) {
            log.warn("Demo owner account missing");
            return;
        }
        assignSeedHomes(account.get().getId());
    }

    private void assignSeedHomes(long owner) {
        var log = org.slf4j.LoggerFactory.getLogger(StayService.class);
        int transferred = 0;
        for (long id = 1; id <= 14; id++) {
            Home home = homes.get(id);
            if (home == null || home.owner != -1 || home.deleted) continue;
            homes.put(id, new Home(owner, home.place, home.details, home.hidden, false));
            transferred++;
        }
        if (transferred > 0) persist();
        log.info("Demo owner assignment: {} transferred", transferred);
    }
    private void clearState(){
        listings.clear(); addresses.clear(); hostPhones.clear(); hostBlocked.clear();
        bookings.clear(); homes.clear(); guestsByCode.clear(); chats.clear(); reviews.clear(); inboxes.clear(); rates.clear(); payments.clear(); feedback.clear();
    }
    private String serialize(){
        try {
            return json.writeValueAsString(new State(listings,addresses,hostPhones,hostBlocked,bookings,
                homes,guestsByCode,chats,reviews,inboxes,rates,payments,feedback));
        } catch(java.io.IOException e){throw new IllegalStateException(e);}
    }
    private void restore(String data){
        try {
            State s=json.readValue(data,State.class);
            clearState();
            listings.putAll(s.listings); addresses.putAll(s.addresses); hostPhones.putAll(s.phones);
            hostBlocked.putAll(s.blocks); bookings.putAll(s.bookings); homes.putAll(s.homes);
            guestsByCode.putAll(s.guests); chats.putAll(s.chats); reviews.putAll(s.reviews);
            if(s.rates!=null) rates.putAll(s.rates);
            if(s.payments!=null) payments.putAll(s.payments);
            if(s.feedback!=null) feedback.putAll(s.feedback);
            if (s.inboxes != null) inboxes.putAll(s.inboxes); // Старые снимки H2 не содержат уведомлений.
        } catch(java.io.IOException e){throw new IllegalStateException(e);}
    }
    private void persist(){
        if(db==null) return;
        try {
            String next=serialize();
            if (db.update("update "+prefix+"stay_state set payload=? where id=1 and payload=?",next,snapshot)!=1) {
                snapshot=db.queryForObject("select payload from "+prefix+"stay_state where id=1",String.class);
                throw new ResponseStatusException(HttpStatus.CONFLICT,"Состояние изменилось. Повторите действие.");
            }
            snapshot=next;
        } catch(RuntimeException e){restore(snapshot); throw e;}
    }
    private boolean visible(long id) {
        return homes.containsKey(id) && !homes.get(id).hidden && !homes.get(id).deleted && homes.get(id).place!=null && !clean(addresses.get(id)).isEmpty();
    }
    private void require(boolean condition){
        if(!condition) throw new ResponseStatusException(HttpStatus.FORBIDDEN,"Нет доступа");
    }
    public synchronized void owner(long id,long uid){
        require(homes.containsKey(id) && !homes.get(id).deleted && homes.get(id).owner==uid);
    }
    public synchronized void guest(String code,long uid){
        require(Long.valueOf(uid).equals(guestsByCode.get(code)));
    }
    public synchronized void host(String code,long uid){
        owner(booking(code).listingId(),uid);
    }
    public synchronized Booking request(BookingRequest r,long uid){
        require(listing(r.listingId())!=null && homes.get(r.listingId()).owner!=uid);
        if(Boolean.TRUE.equals(r.needDocs())&&!listing(r.listingId()).docsForAccounting()) throw bad("Документы недоступны");
        Booking b=createBooking(r);
        guestsByCode.put(b.id(),uid);
        notifyStatus(b);
        persist();
        return b;
    }
    public synchronized List<BookingView> mine(long uid,boolean host){
        expireOverdue();
        return bookings.values().stream().filter(b->host ? homes.get(b.listingId()).owner==uid :
                Long.valueOf(uid).equals(guestsByCode.get(b.id())))
            .sorted(Comparator.comparing(Booking::createdAt).reversed()).map(b->{
                BookingView v=view(b.id());
                return host ? new BookingView(v.id(),v.status(),v.secondsLeft(),b.forHost(),
                        v.listing(),v.address(),v.hostPhone(),v.house(),v.ownListing(), v.settlement()) : v;
            }).toList();
    }
    private boolean hasReservedNights(long id) {
        LocalDate today = LocalDate.now(BISHKEK);
        return bookings.values().stream().anyMatch(b -> b.listingId()==id && b.checkOut().isAfter(today)
                && (waiting(b) || b.status()==BookingStatus.CONFIRMED));
    }

    public enum ListingAction { HIDE, PUBLISH, DELETE }

    // Одна блокировка с созданием брони. Старые заявки и переписка сохраняют ссылку на квартиру.
    public synchronized void changeListing(long id, long uid, ListingAction action) {
        owner(id,uid);
        expireOverdue();
        Home home = homes.get(id);
        if (action==ListingAction.PUBLISH) {
            if (home.place==null || clean(addresses.get(id)).isEmpty()) throw bad("Сначала укажите точный адрес дома");
        } else if (hasReservedNights(id)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "Есть заявка в ожидании или действующая бронь. Скрыть или удалить объявление пока нельзя.");
        }
        homes.put(id,new Home(uid,home.place,home.details,action==ListingAction.HIDE,action==ListingAction.DELETE));
        persist();
    }

    public synchronized List<Map<String,Object>> owned(long uid){
        expireOverdue();
        return listings.values().stream().filter(l->homes.get(l.id()).owner==uid && !homes.get(l.id()).deleted)
            .map(l->Map.<String,Object>of("listing",l,"home",homes.get(l.id()),"visible",visible(l.id()),
                    "percent",rates.getOrDefault(l.id(),0),"blocks",hostBlocked.getOrDefault(l.id(),Set.of()),"reserved",hasReservedNights(l.id()))).toList();
    }
    public synchronized Map<Long,List<Double>> points(){
        Map<Long,List<Double>> result=new HashMap<>();
        homes.forEach((id,h)->{
            if (!visible(id)) return;
            if (listings.get(id).imported()!=null && h.place.id().startsWith("lalafo-"))
                result.put(id,List.of(h.place.lat(),h.place.lon()));
            else result.put(id,List.of(Math.round(h.place.lat()*200)/200d,Math.round(h.place.lon()*200)/200d));
        });
        return result;
    }
    public Listing edit(Edit r,long uid,String name,String phone,GeoService geo){
        return edit(r,uid,name,phone,geo,null);
    }

    public synchronized byte[] listingPhoto(long id,String key){
        Listing l=listing(id);
        if (!l.photos().contains(photoBase+id+"/photos/"+key))
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        return db.queryForObject("select content from "+prefix+"listing_photos where listing_id=? and id=?",byte[].class,id,key);
    }

    public synchronized Listing edit(Edit r,long uid,String name,String phone,GeoService geo,byte[] jpeg){
        long id=r.id==null ? listings.values().stream().filter(l->l.imported()==null).mapToLong(Listing::id).max().orElse(0)+1 : r.id;
        if(r.id!=null) owner(id,uid);
        if (r.percent != null && (r.percent < 0 || r.percent > 100 || r.percent % 1 != 0))
            throw bad("Предоплата должна быть целым числом от 0 до 100%");
        if(clean(r.title).length()<4 || clean(r.title).length()>120 || clean(r.district).length()<2 ||
            clean(r.district).length()>60 || r.rooms<1 || r.rooms>20 || r.maxGuests<1 || r.maxGuests>30 ||
            r.weekdayPrice<300 || r.weekendPrice<300 || r.weekdayPrice>100000 || r.weekendPrice>100000 ||
            clean(r.details).length()>200) throw bad("Проверьте название, район, вместимость и цены");
        if(clean(r.placeId).isEmpty()) throw bad("Укажите точный адрес дома");
        var old=homes.get(id);
        var place=old!=null && old.place!=null && r.placeId.equals(old.place.id()) ? old.place : geo.resolve(r.placeId);
        expireOverdue();
        if(old!=null && !place.equals(old.place) && bookings.values().stream().anyMatch(b->b.listingId()==id &&
            !b.checkOut().isBefore(LocalDate.now(BISHKEK)) && (b.status()==BookingStatus.CONFIRMED || waiting(b))))
            throw bad("У квартиры есть активные брони. Адрес менять нельзя");
        String photo=clean(r.photo);
        if(!photo.isEmpty() && (photo.length()>1000 || !photo.matches("https://[a-zA-Z0-9.-]+/[a-zA-Z0-9._~/?&=%+-]+")))
            throw bad("Укажите HTTPS-ссылку на фотографию");
        double km=Math.round(Math.hypot((place.lat()-42.875)*111,(place.lon()-74.604)*81)*10)/10d;
        validateProfile(r.profile);
        List<String> amenities=new ArrayList<>();
        if (r.amenities != null) {
            if (r.amenities.size()>40) throw bad("Выберите до 40 удобств");
            for (String item : r.amenities) {
                String value=clean(item);
                if (value.isEmpty() || value.length()>60) throw bad("Проверьте название удобства");
                if (!amenities.contains(value) && !value.equals("Рабочее место") &&
                    !value.equals("Документы для бухгалтерии")) amenities.add(value);
            }
        }
        if(r.workspace) amenities.add("Рабочее место");
        if(r.docsForAccounting) amenities.add("Документы для бухгалтерии");
        String key=java.util.UUID.randomUUID().toString();
        if(jpeg!=null){
            if(!photo.isEmpty()) throw bad("Выберите либо файл, либо ссылку");
            photo=photoBase+id+"/photos/"+key;
            db.update("insert into "+prefix+"listing_photos(id,listing_id,content) values(?,?,?)",key,id,jpeg);
        }
        Listing l=new Listing(id,clean(r.title),clean(r.district),r.rooms,r.maxGuests,r.weekdayPrice,r.weekendPrice,
            r.docsForAccounting,r.workspace,km,(int)Math.ceil(km*13),name,
            photo.isEmpty() ? (r.id==null ? List.of("/flats/0.jpg") : listings.get(id).photos()) : List.of(photo),List.copyOf(amenities),r.profile, r.id==null ? null : listings.get(id).imported());
        listings.put(id,l);
        homes.put(id,new Home(uid,place,clean(r.details),old!=null && old.hidden,false));
        addresses.put(id,place.name()+(clean(r.details).isEmpty()?"":", "+clean(r.details)));
        hostPhones.put(id,phone);
        if (r.percent != null) rates.put(id,r.percent.intValue());
        hostBlocked.putIfAbsent(id,new HashSet<>());
        try { persist(); }
        catch(RuntimeException e){
            if(jpeg!=null) db.update("delete from "+prefix+"listing_photos where id=?",key);
            throw e;
        }
        if(!photo.isEmpty()) db.update("delete from "+prefix+"listing_photos where listing_id=? and id<>?",id,key);
        return l;
    }
    // При передаче квартиры прежний гость может стать её владельцем.
    private boolean sameParticipant(Booking b) {
        Home home = homes.get(b.listingId());
        return home != null && Long.valueOf(home.owner()).equals(guestsByCode.get(b.id()));
    }

    public record ChatInfo(boolean host, boolean readOnly, String guestName, String hostName, long listingId,
                           String title, LocalDate checkIn, LocalDate checkOut) {}

    public synchronized ChatInfo chatInfo(String code, long uid) {
        Booking b = booking(code);
        boolean host = homes.get(b.listingId()).owner == uid;
        if (!host) guest(b.id(), uid);
        Listing l = listings.get(b.listingId());
        return new ChatInfo(host, sameParticipant(b), b.guestName(), l.hostName(), l.id(), l.title(), b.checkIn(), b.checkOut());
    }

    public synchronized List<Listing> favorites(long uid) {
        return db.queryForList("select listing_id from "+prefix+"stay_favorites where uid=? order by added desc",Long.class,uid)
            .stream().filter(this::visible).map(listings::get).toList();
    }

    public synchronized void favorite(long uid,long id,boolean add) {
        if (add) {
            listing(id);
            if (db.queryForList("select listing_id from "+prefix+"stay_favorites where uid=? and listing_id=?",Long.class,uid,id).isEmpty())
                db.update("insert into "+prefix+"stay_favorites(uid,listing_id,added) values(?,?,?)",uid,id,System.currentTimeMillis());
        } else db.update("delete from "+prefix+"stay_favorites where uid=? and listing_id=?",uid,id);
    }

    public synchronized List<Conversation> conversations(long uid) {
        expireOverdue();
        return bookings.values().stream()
            .filter(b -> homes.get(b.listingId()).owner==uid || Long.valueOf(uid).equals(guestsByCode.get(b.id())))
            .map(b -> {
                var lines = chats.getOrDefault(b.id(), List.of());
                Line last = lines.isEmpty() ? null : lines.get(lines.size()-1);
                return new Conversation(b.id(),chatInfo(b.id(),uid),b.status(),last,last==null?b.createdAt():last.time());
            }).sorted(Comparator.comparing(Conversation::updated).reversed()).toList();
    }

    public synchronized List<Line> upload(String code,long uid,String caption,String name,byte[] bytes) {
        require(!chatInfo(code,uid).readOnly());
        if (bytes.length==0 || bytes.length>5*1024*1024) throw bad("Размер файла от 1 байта до 5 МБ");
        if (name==null || name.length()>140 || !name.matches("[\\p{L}\\p{N} _().,+-]+[.][A-Za-z0-9]+"))
            throw bad("Переименуйте файл, оставив буквы, цифры, пробелы и дефисы");
        String ext=name.substring(name.lastIndexOf('.')+1).toLowerCase(java.util.Locale.ROOT);
        String type=switch(ext){
            case "png" -> "image/png";
            case "jpg","jpeg" -> "image/jpeg";
            case "webp" -> "image/webp";
            case "pdf","txt","docx","xlsx","csv" -> "application/octet-stream";
            default -> throw bad("Поддерживаются JPG, PNG, WebP, PDF, TXT, DOCX, XLSX и CSV");
        };
        String signature=java.util.HexFormat.of().formatHex(bytes,0,Math.min(12,bytes.length));
        boolean valid=switch(ext){
            case "png" -> signature.startsWith("89504e470d0a1a0a");
            case "jpg","jpeg" -> signature.startsWith("ffd8ff");
            case "webp" -> signature.matches("52494646.{8}57454250");
            case "pdf" -> signature.startsWith("25504446");
            case "docx","xlsx" -> signature.startsWith("504b0304");
            default -> true;
        };
        if (!valid) throw bad("Содержимое файла не соответствует расширению");
        var file=new Attachment(java.util.UUID.randomUUID().toString(),name,type,bytes.length);
        String key=booking(code).id();
        db.update("insert into "+prefix+"stay_files(id,booking_id,content) values(?,?,?)",file.id(),key,bytes);
        try {
            return writeLine(key,uid,clean(caption),file);
        } catch(RuntimeException e) {
            db.update("delete from "+prefix+"stay_files where id=?",file.id());
            throw e;
        }
    }

    public synchronized byte[] download(String code,long uid,String id) {
        chatInfo(code,uid);
        String key=booking(code).id();
        require(chats.getOrDefault(key,List.of()).stream().anyMatch(m->m.file()!=null && m.file().id().equals(id)));
        return db.queryForObject("select content from "+prefix+"stay_files where booking_id=? and id=?",byte[].class,key,id);
    }

    public synchronized List<Line> chat(String code,long uid,String message){
        return writeLine(code,uid,message,null);
    }
    private List<Line> writeLine(String code,long uid,String message,Attachment file){
        Booking b=booking(code);
        code=b.id();
        boolean isHost=homes.get(b.listingId()).owner==uid;
        if(!isHost) guest(code,uid);
        var lines=chats.computeIfAbsent(code,k->new ArrayList<>());
        if(message!=null){
            require(!sameParticipant(b));
            String value=clean(message);
            if((value.isEmpty()&&file==null)||value.length()>1000) throw bad("Сообщение от 1 до 1000 символов");
            lines.add(new Line(isHost,value,Instant.now(),file));
            if(value.isEmpty())value="Файл · "+file.name();
            long recipient = isHost ? guestsByCode.get(code) : homes.get(b.listingId()).owner;
            String preview = value.codePointCount(0,value.length()) <= 90 ? value :
                    value.substring(0,value.offsetByCodePoints(0,90)) + "…";
            notifyUser(recipient, b, !isHost, "MESSAGE",
                    isHost ? "Сообщение от хозяина" : "Сообщение от гостя", preview);
            persist();
        }
        return List.copyOf(lines);
    }
    public synchronized Review review(String code,long uid,Review input){
        guest(code,uid);
        Booking b=booking(code);
        require(!sameParticipant(b));
        if(b.status()!=BookingStatus.CONFIRMED || reviews.containsKey(code)) throw bad("Нужна подтверждённая бронь без отзыва");
        if(input.stars<1 || input.stars>5 || clean(input.text).isEmpty() || clean(input.text).length()>500 || !REVIEW_TAGS.containsAll(input.tags))
            throw bad("Укажите оценку и отзыв до 500 символов");
        Review result=new Review(input.stars,clean(input.text),b.listingId(),input.tags);
        reviews.put(code,result);
        persist();
        return result;
    }
    public synchronized List<GuestReview> reviews(long id){
        listing(id);
        List<GuestReview> result = new ArrayList<>();
        reviews.forEach((code,r) -> {
            Booking b = bookings.get(code);
            if (r.listingId()!=id || b==null || b.listingId()!=id || b.status()!=BookingStatus.CONFIRMED) return;
            String first = b.guestName().strip().split("\\s+")[0];
            if (!first.matches("[\\p{L}\\p{M}'’-]{1,40}")) first = "Гость";
            result.add(new GuestReview(r.stars(), r.text(), r.tags(), first,
                    java.time.YearMonth.from(b.checkIn()).toString(), b.nights()));
        });
        java.util.Collections.reverse(result);
        return result;
    }
    public synchronized boolean reviewed(String code){return reviews.containsKey(code);}
}
