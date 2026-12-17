package kg.hackbishkek.shortstay.service;

import kg.hackbishkek.shortstay.model.Booking;
import kg.hackbishkek.shortstay.model.Listing;
import org.springframework.stereotype.Component;

/** Заглушка уведомлений: печатает в консоль. Заменится Telegram-ботом. */
@Component
public class LogNotifier implements BookingNotifier {
    @Override
    public void newBooking(Booking b, Listing l) {
        System.out.printf("[NOTIFY] Новая заявка %s: %s, %s–%s, %d гост., %d сом%n",
                b.id(), l.title(), b.checkIn(), b.checkOut(), b.guests(), b.totalPrice());
    }

    @Override
    public void expired(Booking b, Listing l) {
        System.out.printf("[NOTIFY] Заявка %s истекла — даты освобождены%n", b.id());
    }

    @Override
    public void cancelledByGuest(Booking b, Listing l) {
        System.out.printf("[NOTIFY] Гость отменил заявку %s%n", b.id());
    }
}
