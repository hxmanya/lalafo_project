package kg.hackbishkek.shortstay.model;

import java.time.Instant;
import java.time.LocalDate;

/**
 * Заявка на бронь. id — случайный код (не 1, 2, 3...), чтобы чужие брони нельзя было перебрать.
 * checkOut не входит в занятые ночи (выезд утром).
 */
public record Booking(
        String id,
        long listingId,
        LocalDate checkIn,
        LocalDate checkOut,
        int nights,
        int guests,
        String guestName,
        String guestPhone,
        String comment,
        boolean needDocs,
        int totalPrice,
        BookingStatus status,
        Instant createdAt,
        Instant expiresAt
) {
    public Booking forHost() {
        if(status==BookingStatus.CONFIRMED) return this;
        return new Booking(id,listingId,checkIn,checkOut,nights,guests,guestName,null,comment,
                needDocs,totalPrice,status,createdAt,expiresAt);
    }

    public Booking withStatus(BookingStatus newStatus) {
        return new Booking(id, listingId, checkIn, checkOut, nights, guests, guestName, guestPhone,
                comment, needDocs, totalPrice, newStatus, createdAt, expiresAt);
    }
}
