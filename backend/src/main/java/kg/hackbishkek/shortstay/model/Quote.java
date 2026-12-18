package kg.hackbishkek.shortstay.model;

import java.time.LocalDate;
import java.util.List;

/** Расчёт цены за выбранные даты: по каждой ночи и итог. */
public record Quote(
        long listingId,
        LocalDate checkIn,
        LocalDate checkOut,
        int nights,
        List<NightPrice> breakdown,
        int total,
        boolean available, int percent
) {
    public record NightPrice(LocalDate date, int price, boolean weekend) {
    }
}
