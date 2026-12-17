package kg.hackbishkek.shortstay.service;

import kg.hackbishkek.shortstay.model.Booking;
import kg.hackbishkek.shortstay.model.BookingRequest;
import kg.hackbishkek.shortstay.model.BookingStatus;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;

import java.time.DayOfWeek;
import java.time.LocalDate;

import static org.junit.jupiter.api.Assertions.*;

/** Запуск: cd backend && mvn test */
class StayServiceTest {

    private StayService s;
    private LocalDate wed; // ближайшая среда через 20+ дней

    @BeforeEach
    void setUp() {
        s = new StayService(new LogNotifier(), 60);
        LocalDate d = LocalDate.now(StayService.BISHKEK).plusDays(20);
        while (d.getDayOfWeek() != DayOfWeek.WEDNESDAY) d = d.plusDays(1);
        wed = d;
    }

    private BookingRequest req(long listingId, LocalDate in, LocalDate out, String phone) {
        return new BookingRequest(listingId, in, out, 1, "Бекзат", phone, null, false);
    }

    @Test
    void priceWeekdaysPlusFriday() {
        // ср 2500 + чт 2500 + пт 3000
        assertEquals(8000, s.quote(1, wed, wed.plusDays(3)).total());
    }

    @Test
    void pendingHoldsDatesAndBlocksDoubleBooking() {
        Booking b = s.createBooking(req(1, wed, wed.plusDays(3), "0700123456"));
        assertEquals(BookingStatus.PENDING, b.status());
        assertEquals("+996700123456", b.guestPhone());
        assertFalse(s.quote(1, wed.plusDays(1), wed.plusDays(2)).available());
        assertThrows(ResponseStatusException.class, () -> s.createBooking(req(1, wed.plusDays(1), wed.plusDays(2), "0555123456")));
    }

    @Test
    void addressHiddenUntilConfirmed() {
        Booking b = s.createBooking(req(1, wed, wed.plusDays(1), "0700123456"));
        assertNull(s.view(b.id()).address());
        s.confirm(b.id());
        assertNotNull(s.view(b.id()).address());
        assertThrows(ResponseStatusException.class, () -> s.decline(b.id()));
    }

    @Test
    void declineFreesDatesAndGivesSimilar() {
        Booking b = s.createBooking(req(2, wed, wed.plusDays(2), "0700123456"));
        s.decline(b.id());
        assertTrue(s.quote(2, wed, wed.plusDays(2)).available());
        assertFalse(s.similar(b.id(), 6).isEmpty());
        assertTrue(s.similar(b.id(), 6).stream().noneMatch(c -> c.listing().id() == 2));
    }

    @Test
    void noAnswerExpires() throws InterruptedException {
        StayService fast = new StayService(new LogNotifier(), 0);
        Booking b = fast.createBooking(req(1, wed, wed.plusDays(1), "0700123456"));
        Thread.sleep(10);
        fast.expireOverdue();
        assertEquals(BookingStatus.EXPIRED, fast.view(b.id()).status());
        assertTrue(fast.quote(1, wed, wed.plusDays(1)).available());
    }

    @Test
    void validationAndSpamLimit() {
        assertThrows(ResponseStatusException.class, () -> s.createBooking(req(3, wed, wed.plusDays(1), "12345")));
        s.createBooking(req(3, wed, wed.plusDays(1), "0777000000"));
        s.createBooking(req(4, wed, wed.plusDays(1), "0777000000"));
        assertThrows(ResponseStatusException.class, () -> s.createBooking(req(5, wed, wed.plusDays(1), "0777000000")));
    }

    @Test
    void filters() {
        assertEquals(14, s.search(null, null, null, null, null, null, null, null, null).size());
        assertTrue(s.search(wed, wed.plusDays(3), null, true, null, null, null, null, "price")
                .stream().allMatch(c -> c.listing().docsForAccounting()));
    }
}
