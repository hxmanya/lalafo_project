package kg.hackbishkek.shortstay.model;

/** Хозяин меняет цены: будни (вс–чт) и выходные (пт–сб). */
public record PricesRequest(Integer weekdayPrice, Integer weekendPrice, Integer percent) {
}
