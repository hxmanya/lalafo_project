package kg.hackbishkek.shortstay.model;

/** PENDING держит даты, пока хозяин не ответил. Остальные статусы — финальные. */
public enum BookingStatus {
    PENDING,    // ждёт ответа хозяина (таймер)
    AWAITING_PAYMENT,
    CONFIRMED,  // хозяин подтвердил — даты закрыты
    DECLINED,   // хозяин отклонил — даты освобождены
    EXPIRED,    // хозяин не ответил вовремя — даты освобождены
    CANCELLED   // гость отменил запрос
}
