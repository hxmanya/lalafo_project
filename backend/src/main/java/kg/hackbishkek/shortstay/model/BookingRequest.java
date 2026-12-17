package kg.hackbishkek.shortstay.model;

import java.time.LocalDate;

public record BookingRequest(
        long listingId,
        LocalDate checkIn,
        LocalDate checkOut,
        Integer guests,
        String guestName,
        String guestPhone,
        String comment,
        Boolean needDocs
) {
}
