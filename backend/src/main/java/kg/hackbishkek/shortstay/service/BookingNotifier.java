package kg.hackbishkek.shortstay.service;

import kg.hackbishkek.shortstay.model.Booking;
import kg.hackbishkek.shortstay.model.Listing;

/**
 * Куда сообщать хозяину о событиях брони.
 * Сейчас работает LogNotifier (пишет в консоль).
 * Telegram-бот: создать TelegramNotifier implements BookingNotifier с @Component @Primary.
 */
public interface BookingNotifier {
    void newBooking(Booking booking, Listing listing);

    void expired(Booking booking, Listing listing);

    void cancelledByGuest(Booking booking, Listing listing);
}
