package kg.hackbishkek.shortstay.service;

import com.fasterxml.jackson.databind.JsonNode;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestClient;
import org.springframework.web.server.ResponseStatusException;
import java.util.*;

@Service
public class GeoService {
    public record Place(String id, String name, double lat, double lon, boolean building) {}
    private final String key;
    private final boolean demo;
    private final Map<String, Place> cache = Collections.synchronizedMap(new LinkedHashMap<>() {
        protected boolean removeEldestEntry(Map.Entry<String,Place> e) { return size()>2000; }
    });
    public static final List<Place> samples = List.of(
        sample(1,"Джал-29, 12",42.830093,74.56843), sample(2,"Бульвар Эркиндик, 35",42.872842,74.607149),
        sample(3,"7 микрорайон, 18",42.826446,74.61657), sample(4,"Садырбаева, 147",42.854,74.565),
        sample(5,"Джал-23, 7",42.837294,74.566512), sample(6,"12 микрорайон, 4",42.817131,74.637673),
        sample(7,"Ахунбаева, 98",42.842556,74.601842), sample(8,"Чуй, 251",42.8781,74.587525),
        sample(9,"Асанбай, 21",42.819928,74.622978), sample(10,"Восток-5, 9",42.872262,74.635108),
        sample(11,"Логвиненко, 19",42.867425,74.598908), sample(12,"Киевская, 148",42.87461,74.590168),
        sample(13,"Сухомлинова, 4",42.846158,74.591537), sample(14,"Асанбай, 50",42.810,74.617),
        sample(15,"Манаса, 40",42.874,74.588), sample(16,"Токтогула, 125",42.870,74.597),
        new Place("square","Площадь Ала-Тоо",42.875,74.604,false),
        new Place("south","Южные микрорайоны",42.823,74.622,false),
        new Place("west","Ошский рынок",42.875,74.569,false)
    );
    static Place sample(int i,String name,double lat,double lon) {
        return new Place("demo"+i,name,lat,lon,true);
    }
    public GeoService(@Value("${DGIS_API_KEY:}") String key, @Value("${app.demo:false}") boolean demo) {
        this.key=key;
        this.demo=demo;
    }
    public boolean connected(){return !key.isBlank();}
    public Place resolve(String id) {
        Place place=cache.get(id);
        if(place==null || !place.building()) throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
            "Выберите дом заново из подсказок");
        return place;
    }
    private String normalize(String s){
        return s.toLowerCase(Locale.ROOT).replace("бишкек","").replace("микрорайон","мкр")
            .replaceAll("[^а-яёa-z0-9]","");
    }
    public List<Place> find(String query, boolean buildings) {
        if(query.length()>120) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        List<Place> result=new ArrayList<>();
        if(!connected()){
            if(demo) for(Place p:samples)
                if(!p.id().equals("demo4") && !p.id().equals("demo14") && (!buildings || p.building()) && normalize(p.name()).contains(normalize(query))) result.add(p);
        } else if(query.trim().length()>=2) {
            try {
                var factory=new org.springframework.http.client.SimpleClientHttpRequestFactory();
                factory.setConnectTimeout(3000);
                factory.setReadTimeout(4500);
                JsonNode response=RestClient.builder().requestFactory(factory)
                    .baseUrl("https://catalog.api.2gis.com").build().get()
                    .uri(u->u.path("/3.0/items/geocode").queryParam("q","{q}")
                        .queryParam("fields","items.point,items.full_address_name,items.adm_div")
                        .queryParam("key","{key}").build(query.toLowerCase(Locale.ROOT).startsWith("бишкек") ? query : "Бишкек, "+query,key))
                    .retrieve().body(JsonNode.class);
                int code=response.path("meta").path("code").asInt();
                if(code!=200 && code!=404) throw new IllegalStateException();
                for(JsonNode item:response.path("result").path("items")){
                    double lat=item.path("point").path("lat").asDouble(), lon=item.path("point").path("lon").asDouble();
                    boolean house=item.path("type").asText().equals("building");
                    if(lat<42.78 || lat>42.96 || lon<74.45 || lon>74.75 || buildings&&!house) continue;
                    String name=item.path("full_address_name").asText(item.path("name").asText());
                    if(house && (!name.matches(".*[0-9].*") || !item.path("adm_div").toString().contains("Бишкек"))) continue;
                    result.add(new Place(item.path("id").asText(),name,lat,lon,house));
                }
            } catch(Exception ex) {
                throw new ResponseStatusException(HttpStatus.BAD_GATEWAY,"Не удалось получить адреса 2ГИС. Проверьте сеть и доступ ключа к геокодеру.");
            }
        }
        result.forEach(p->cache.put(p.id(),p));
        return result;
    }
}
