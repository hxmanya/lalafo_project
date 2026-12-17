package kg.hackbishkek.shortstay.model;

import java.util.List;

/**
 * Объявление посуточной квартиры.
 * address и hostPhone гость видит только после подтверждения брони (см. BookingView).
 */
public record Listing(
        long id,
        String title,
        String district,
        int rooms,
        int maxGuests,
        int weekdayPrice,          // цена за ночь вс–чт, сом
        int weekendPrice,          // цена за ночь пт и сб, сом
        boolean docsForAccounting, // хозяин даёт чек/акт для командировки
        boolean workspace,         // есть рабочий стол
        double distanceKm,         // до центра / офиса (моковые данные)
        int walkMinutes,
        String hostName,
        List<String> photos,
        List<String> amenities,
        Listing.Profile profile,
        ImportInfo imported
) {
    public record ImportInfo(long sourceId, String area, Integer fair, Integer band,
                             boolean archived, boolean estimatedPrice, boolean estimatedGuests) {}

    public record Profile(Integer area, String beds, String floor, String view, Integer deposit,
                          String checkIn, String checkOut, Boolean children, Boolean pets,
                          Boolean smoking, Boolean parties, Boolean contactless, Boolean monthly,
                          String description, String rules) {}
}
