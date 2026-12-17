package kg.hackbishkek.shortstay.model;

/** Карточка в списке: объявление + свободно ли на выбранные даты + итог за них. */
public record ListingCard(
        Listing listing,
        Boolean available, // null, если даты не выбраны
        Integer nights,
        Integer total
) {
}
