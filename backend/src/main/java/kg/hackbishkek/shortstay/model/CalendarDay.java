package kg.hackbishkek.shortstay.model;

import java.time.LocalDate;

/** Одна ночь в календаре: цена и занята ли. */
public record CalendarDay(LocalDate date, int price, boolean weekend, boolean busy) {
}
