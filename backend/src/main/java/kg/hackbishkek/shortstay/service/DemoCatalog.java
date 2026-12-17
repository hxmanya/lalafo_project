package kg.hackbishkek.shortstay.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import kg.hackbishkek.shortstay.model.Listing;
import java.io.IOException;
import java.util.Arrays;
import java.util.List;

final class DemoCatalog {
    record Entry(Listing listing, GeoService.Place place) {}

    private record Row(long id, String title, String district, int rooms, int guests,
                       Integer price, boolean usd, double[] coords, String area, Integer band,
                       Integer fair, String photo, boolean archived, List<String> amenities) {}

    static List<Entry> read(ObjectMapper mapper) {
        try (var stream = DemoCatalog.class.getResourceAsStream("/lalafo.json")) {
            if (stream == null) throw new IllegalStateException("Missing demo catalog");
            Row[] rows = mapper.readValue(stream, Row[].class);
            int[] prices = Arrays.stream(rows).filter(r -> !r.usd && r.price != null && r.price >= 300)
                    .mapToInt(Row::price).sorted().toArray();
            int median = prices.length == 0 ? 2500 : prices[prices.length / 2];
            return Arrays.stream(rows).map(row -> convert(row, median)).toList();
        } catch (IOException e) {
            throw new IllegalStateException("Cannot load demo catalog", e);
        }
    }

    private static Entry convert(Row row, int median) {
        boolean estimate = row.usd || row.price == null || row.price < 300;
        int rate = estimate ? median : row.price;
        int guests = row.guests > 0 ? row.guests : 2;
        double lat = row.coords[0], lon = row.coords[1];
        double km = Math.round(Math.hypot((lat-42.875)*111,(lon-74.604)*81)*10)/10d;
        var place = new GeoService.Place("lalafo-"+row.id, "Бишкек · "+row.district, lat, lon, false);
        var source = new Listing.ImportInfo(row.id, row.area, row.fair, row.band, row.archived,
                estimate, row.guests == 0);
        String photo = row.photo == null ? "/flats/placeholder.svg" : row.photo;
        var listing = new Listing(row.id, row.title, row.district, row.rooms, guests, rate, rate,
                false, false, km, (int)Math.ceil(km*13), "Демо-арендодатель",
                List.of(photo), row.amenities, null, source);
        return new Entry(listing, place);
    }
}
