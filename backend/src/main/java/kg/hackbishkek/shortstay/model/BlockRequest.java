package kg.hackbishkek.shortstay.model;

import java.time.LocalDate;

/** Хозяин отмечает даты как занятые (бронь пришла по телефону/WhatsApp). to не включается. */
public record BlockRequest(LocalDate from, LocalDate to) {
}
