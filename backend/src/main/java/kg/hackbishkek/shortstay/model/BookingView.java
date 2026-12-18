package kg.hackbishkek.shortstay.model;

/**
 * То, что видит гость на странице статуса.
 * address и hostPhone приходят только когда статус CONFIRMED, иначе null.
 */
public record BookingView(
        String id,
        BookingStatus status,
        long secondsLeft,
        Booking booking,
        ListingCard listing,
        String address,
        String hostPhone, String house, boolean ownListing, kg.hackbishkek.shortstay.service.StayService.Settlement settlement
) {
}
