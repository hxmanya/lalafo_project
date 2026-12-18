package kg.hackbishkek.shortstay.web;

import kg.hackbishkek.shortstay.model.BlockRequest;
import kg.hackbishkek.shortstay.model.Booking;
import kg.hackbishkek.shortstay.model.BookingRequest;
import kg.hackbishkek.shortstay.model.BookingView;
import kg.hackbishkek.shortstay.model.CalendarDay;
import kg.hackbishkek.shortstay.model.Listing;
import kg.hackbishkek.shortstay.model.ListingCard;
import kg.hackbishkek.shortstay.model.PricesRequest;
import kg.hackbishkek.shortstay.model.Quote;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.HttpStatus;
import kg.hackbishkek.shortstay.service.*;
import kg.hackbishkek.shortstay.repository.UserRepository;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestPart;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;

/**
 * REST API. Даты — YYYY-MM-DD. Выезд (checkOut / to) не включается: это утро после последней ночи.
 */
@RestController
@RequestMapping("/api")

public class StayController {

    protected final StayService service;
    private final GeoService geo;
    private final JwtService jwt;
    private final HttpServletRequest http;
    private final UserRepository users;

    public StayController(StayService service, GeoService geo, JwtService jwt, HttpServletRequest http, UserRepository users) {
        this.service=service;
        this.geo=geo;
        this.jwt=jwt;
        this.http=http;
        this.users=users;
    }
    protected record Actor(long id,String name,String phone){}
    protected Actor actor(){
        String header=http.getHeader("Authorization");
        if(header!=null && header.startsWith("Bearer ")){
            try{
                long id=jwt.extractUserId(header.substring(7));
                if (id <= 0) throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Войдите в аккаунт");
                var u=users.findById(id).orElseThrow();
                return new Actor(id,u.getName(),u.getPhone());
            }catch(io.jsonwebtoken.JwtException | IllegalArgumentException | java.util.NoSuchElementException ignored){}
        }
        throw new ResponseStatusException(HttpStatus.UNAUTHORIZED,"Войдите в аккаунт");
    }

    @PostMapping("/bookings/{code}/hold")
    public Object hold(@PathVariable String code) {return service.settle(code,actor().id,false);}

    @PostMapping("/bookings/{code}/arrive")
    public Object arrive(@PathVariable String code) {return service.settle(code,actor().id,true);}

    @PostMapping("/host/bookings/{code}/feedback")
    public Object feedback(@PathVariable String code,@RequestBody StayService.Feedback input) {
        return service.rateGuest(code,actor().id,input);
    }

    @GetMapping("/host/ratings")
    public Object ratings() {return service.ratings(actor().id);}

    public record Dispute(String reason, boolean resolve) {}
    @PostMapping("/bookings/{code}/dispute")
    public void dispute(@PathVariable String code,@RequestBody Dispute request){
        service.dispute(code,actor().id,request.reason(),request.resolve());
    }

    @GetMapping("/session")
    public Map<String, Object> session() {
        Actor a = actor();
        return Map.of("userId", a.id(), "name", a.name(), "phone", a.phone());
    }

    @GetMapping("/places")
    public Map<String,Object> places(@RequestParam String q,@RequestParam(defaultValue="false") boolean buildings){
        return Map.of("connected",geo.connected(),"items",geo.find(q,buildings));
    }
    @GetMapping("/points")
    public Object points(){return service.points();}
    @GetMapping("/host/listings")
    public Object owned(){return service.owned(actor().id);}
    @PostMapping("/host/listings")
    public Object edit(@RequestBody StayService.Edit edit){
        Actor a=actor();
        return service.edit(edit,a.id,a.name,a.phone,geo);
    }
    @PostMapping(value="/host/listings/with-photo", consumes="multipart/form-data")
    public Object editWithPhoto(@RequestPart("listing") StayService.Edit edit,
            @RequestPart("file") org.springframework.web.multipart.MultipartFile file) throws java.io.IOException {
        Actor a=actor();
        return service.edit(edit,a.id,a.name,a.phone,geo,ListingPhoto.decode(file));
    }

    @GetMapping("/listings/{id}/photos/{key}")
    public org.springframework.http.ResponseEntity<byte[]> photo(@PathVariable long id,@PathVariable String key){
        return org.springframework.http.ResponseEntity.ok()
                .header("X-Content-Type-Options","nosniff")
                .contentType(org.springframework.http.MediaType.IMAGE_JPEG)
                .body(service.listingPhoto(id,key));
    }

    @GetMapping("/notifications")
    public List<StayService.Notice> notifications() {
        return service.notifications(actor().id);
    }

    @PostMapping("/notifications/read")
    public List<StayService.Notice> read(@RequestBody java.util.Set<Long> ids) {
        return service.markRead(actor().id, ids);
    }

    @GetMapping("/favorites")
    public Object favorites(){return service.favorites(actor().id);}
    @PutMapping("/favorites/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void favorite(@PathVariable long id){service.favorite(actor().id,id,true);}
    @DeleteMapping("/favorites/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void unfavorite(@PathVariable long id){service.favorite(actor().id,id,false);}

    @GetMapping("/chats")
    public Object conversations(){return service.conversations(actor().id);}

    @PostMapping("/bookings/{code}/chat/files")
    public Object upload(@PathVariable String code,
                         @RequestParam org.springframework.web.multipart.MultipartFile file,
                         @RequestParam(defaultValue="") String text) throws java.io.IOException {
        return service.upload(code,actor().id,text,file.getOriginalFilename(),file.getBytes());
    }

    @GetMapping("/bookings/{code}/chat/files/{fileId}")
    public org.springframework.http.ResponseEntity<byte[]> download(@PathVariable String code,@PathVariable String fileId){
        return org.springframework.http.ResponseEntity.ok()
                .header("Content-Disposition","attachment")
                .header("X-Content-Type-Options","nosniff")
                .header("Cache-Control","private, no-store")
                .contentType(org.springframework.http.MediaType.APPLICATION_OCTET_STREAM)
                .body(service.download(code,actor().id,fileId));
    }

    @GetMapping("/mine")
    public Object mine(@RequestParam(defaultValue="false") boolean host){return service.mine(actor().id,host);}
    @GetMapping("/bookings/{code}/chat/info")
    public StayService.ChatInfo chatInfo(@PathVariable String code) {
        return service.chatInfo(code, actor().id);
    }

    @GetMapping("/bookings/{code}/chat")
    public Object lines(@PathVariable String code){return service.chat(code,actor().id,null);}
    @PostMapping("/bookings/{code}/chat")
    public Object send(@PathVariable String code,@RequestBody Map<String,String> msg){
        return service.chat(code,actor().id,msg.getOrDefault("text",""));
    }
    @PostMapping("/bookings/{code}/review")
    public Object review(@PathVariable String code,@RequestBody StayService.Review review){
        return service.review(code,actor().id,review);
    }
    @GetMapping("/bookings/{code}/review")
    public boolean reviewed(@PathVariable String code){
        service.guest(code,actor().id);
        return service.reviewed(code);
    }
    @GetMapping("/listings/{id}/reviews")
    public Object reviews(@PathVariable long id){return service.reviews(id);}

    @GetMapping("/features")
    public Map<String, Boolean> features(
            @org.springframework.beans.factory.annotation.Value("${TRIAL_ENABLED:false}") String enabled) {
        return Map.of("trial", "true".equalsIgnoreCase(enabled));
    }

    @GetMapping("/health")
    public Map<String, String> health() {
        return Map.of("status", "ok");
    }

    // ---------------- Гость ----------------

    /**
     * Список с фильтрами. Все параметры необязательные.
     * Пример: /api/listings?checkIn=2026-12-20&checkOut=2026-12-23&guests=1&docs=true&maxKm=2&sort=price
     * При выбранных датах по умолчанию возвращаются только свободные (onlyAvailable=false — все).
     */
    @GetMapping("/listings")
    public List<ListingCard> listings(
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate checkIn,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate checkOut,
            @RequestParam(required = false) Integer guests,
            @RequestParam(required = false) Boolean docs,
            @RequestParam(required = false) Boolean workspace,
            @RequestParam(required = false) Double maxKm,
            @RequestParam(required = false) Integer minPrice,
            @RequestParam(required = false) Integer maxPrice,
            @RequestParam(required = false) Boolean onlyAvailable,
            @RequestParam(required = false) String sort) {
        return service.search(checkIn, checkOut, guests, docs, workspace, maxKm, minPrice, maxPrice, onlyAvailable, sort);
    }

    @GetMapping("/listings/{id}")
    public Listing listing(@PathVariable long id) {
        return service.listing(id);
    }

    /** Ночи с ценой и занятостью: /api/listings/1/calendar?from=2026-12-01&to=2027-02-01 */
    @GetMapping("/listings/{id}/calendar")
    public List<CalendarDay> calendar(@PathVariable long id,
                                      @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
                                      @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {
        return service.calendar(id, from, to);
    }

    /** Итог за даты: /api/listings/1/quote?checkIn=2026-12-20&checkOut=2026-12-23 */
    @GetMapping("/listings/{id}/quote")
    public Quote quote(@PathVariable long id,
                       @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate checkIn,
                       @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate checkOut) {
        return service.quote(id, checkIn, checkOut);
    }

    /** Заявка на бронь. Ответ: бронь со статусом PENDING и expiresAt (до когда хозяин должен ответить). */
    @PostMapping("/bookings")
    @ResponseStatus(HttpStatus.CREATED)
    public Booking createBooking(@RequestBody BookingRequest request) {
        Actor a=actor();
        return service.request(new BookingRequest(request.listingId(),request.checkIn(),request.checkOut(),
            request.guests(),a.name,a.phone,request.comment(),request.needDocs()),a.id);
    }

    /** Статус заявки для гостя. Адрес и телефон хозяина — только когда CONFIRMED. */
    @GetMapping("/bookings/{code}")
    public BookingView booking(@PathVariable String code) {
        service.guest(code,actor().id);
        return service.view(code);
    }

    /** Похожие свободные квартиры на те же даты (для DECLINED / EXPIRED). */
    @GetMapping("/bookings/{code}/similar")
    public List<ListingCard> similar(@PathVariable String code,
                                     @RequestParam(defaultValue = "6") int limit) {
        service.guest(code,actor().id);
        return service.similar(code, Math.min(Math.max(limit, 1), 12));
    }

    @PostMapping("/bookings/{code}/cancel")
    public Booking cancel(@PathVariable String code) {
        service.guest(code,actor().id);
        return service.cancelByGuest(code);
    }

    // ---------------- Хозяин ----------------

    @PutMapping("/host/listings/{id}/visibility")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void visibility(@PathVariable long id, @RequestParam boolean visible) {
        service.changeListing(id,actor().id,visible ? StayService.ListingAction.PUBLISH : StayService.ListingAction.HIDE);
    }

    @DeleteMapping("/host/listings/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void deleteListing(@PathVariable long id) {
        service.changeListing(id,actor().id,StayService.ListingAction.DELETE);
    }

    @GetMapping("/host/listings/{id}/bookings")
    public List<Booking> hostBookings(@PathVariable long id) {
        service.owner(id,actor().id);
        return service.bookingsFor(id).stream().map(Booking::forHost).toList();
    }

    @PostMapping("/host/bookings/{code}/confirm")
    public Booking confirm(@PathVariable String code) {
        service.host(code,actor().id);
        return service.confirm(code).forHost();
    }

    @PostMapping("/host/bookings/{code}/decline")
    public Booking decline(@PathVariable String code) {
        service.host(code,actor().id);
        return service.decline(code).forHost();
    }

    /** Закрыть ночи [from, to) — бронь пришла не через Lalafo. */
    @PostMapping("/host/listings/{id}/block")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void block(@PathVariable long id, @RequestBody BlockRequest request) {
        service.owner(id,actor().id);
        service.block(id, request.from(), request.to());
    }

    @DeleteMapping("/host/listings/{id}/block")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void unblock(@PathVariable long id,
                        @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
                        @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {
        service.owner(id,actor().id);
        service.unblock(id, from, to);
    }

    @PutMapping("/host/listings/{id}/prices")
    public Listing prices(@PathVariable long id, @RequestBody PricesRequest request) {
        service.owner(id,actor().id);
        return service.updatePrices(id, request.weekdayPrice(), request.weekendPrice(), request.percent());
    }
}
