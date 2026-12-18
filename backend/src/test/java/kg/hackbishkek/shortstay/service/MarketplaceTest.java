package kg.hackbishkek.shortstay.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import kg.hackbishkek.shortstay.model.*;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.web.server.ResponseStatusException;
import java.time.LocalDate;
import java.util.UUID;
import static org.junit.jupiter.api.Assertions.*;
import static kg.hackbishkek.shortstay.service.StayService.ListingAction.*;

class MarketplaceTest {
    private final JdbcTemplate db = new JdbcTemplate(new DriverManagerDataSource(
        "jdbc:h2:mem:"+UUID.randomUUID()+";DB_CLOSE_DELAY=-1","sa",""));
    private StayService open(){
        var service=new StayService(new LogNotifier(),60);
        service.initStore(db,new ObjectMapper().findAndRegisterModules(),true);
        return service;
    }

    @Test void importsStayBookableAndRememberTheirOwnerAfterRestart() {
        var s = open();
        s.importCatalog(42);
        assertEquals(1224, s.owned(42).size());
        long id = 119158541L;
        assertEquals(id, s.listing(id).imported().sourceId());
        assertTrue(s.points().containsKey(id));
        var date = LocalDate.now(StayService.BISHKEK).plusDays(8);
        var req = new BookingRequest(id, date, date.plusDays(2), 1, "Гость", "0700123456", "", false);
        assertThrows(ResponseStatusException.class, () -> s.request(req,42));
        var first = s.request(req,9);
        assertEquals(first.id(), s.mine(42,true).get(0).id());
        assertThrows(ResponseStatusException.class, () -> s.host(first.id(),9));
        s.host(first.id(),42);
        s.decline(first.id());
        assertTrue(s.quote(id,date,date.plusDays(2)).available());
        var second = s.request(req,9);
        s.confirm(second.id());
        var restored = open();
        restored.importCatalog(42);
        assertEquals(1224, restored.owned(42).size());
        assertEquals(BookingStatus.CONFIRMED,restored.view(second.id()).status());
        assertFalse(restored.quote(id,date,date.plusDays(2)).available());
        assertNull(restored.view(second.id()).hostPhone());
    }

    @Test void priceRangeAppliesToEveryNight() {
        var s = open();
        var start = LocalDate.now(StayService.BISHKEK).plusDays(70);
        var end = start.plusDays(7);
        int min = s.listing(1).weekdayPrice();
        int max = s.listing(1).weekendPrice();
        assertTrue(s.search(start,end,1,null,null,null,min,max,false,null).stream()
                .anyMatch(c -> c.listing().id()==1));
        assertFalse(s.search(start,end,1,null,null,null,min+1,max,false,null).stream()
                .anyMatch(c -> c.listing().id()==1));
    }

    @Test void transferredListingKeepsHistoryButCannotBeReviewedOrMessagedByOwner() throws Exception {
        var s = open();
        var b = send(s);
        s.confirm(b.id());
        s.chat(b.id(),3,"До передачи");
        var mapper = new ObjectMapper();
        var state = mapper.readTree(db.queryForObject("select payload from stay_state where id=1",String.class));
        ((com.fasterxml.jackson.databind.node.ObjectNode)state.path("homes").path("1")).put("owner",3);
        db.update("update stay_state set payload=? where id=1",state.toString());
        var restored = open();
        assertTrue(restored.view(b.id()).ownListing());
        assertTrue(restored.chatInfo(b.id(),3).readOnly());
        assertEquals(1,restored.chat(b.id(),3,null).size());
        assertThrows(ResponseStatusException.class,()->restored.chat(b.id(),3,"Себе"));
        assertThrows(ResponseStatusException.class,()->restored.review(b.id(),3,new StayService.Review(5,"Отзыв",1)));
    }

    @Test void chatParticipantsComeFromBooking() {
        var s = open();
        var b = send(s);
        var guest = s.chatInfo(b.id(), 3);
        var host = s.chatInfo(b.id(), -1);
        assertFalse(guest.host());
        assertTrue(host.host());
        assertEquals(b.guestName(), host.guestName());
        assertEquals(s.listing(b.listingId()).hostName(), guest.hostName());
        assertThrows(ResponseStatusException.class, () -> s.chatInfo(b.id(), 4));
    }

    @Test void privacyChatAndReviewsSurviveRestart(){
        var s=open();
        LocalDate d=LocalDate.now(StayService.BISHKEK).plusDays(50);
        Booking b=s.request(new BookingRequest(1,d,d.plusDays(2),1,"Гость","0700123456","",false),3);
        assertThrows(ResponseStatusException.class,()->s.guest(b.id(),2));
        assertThrows(ResponseStatusException.class,()->s.host(b.id(),3));
        assertThrows(ResponseStatusException.class,()->s.chat(b.id(),2,"Чужой"));
        assertNull(s.mine(-1,true).get(0).booking().guestPhone());
        assertNull(s.view(b.id()).house());
        var review=new StayService.Review(5,"Отлично",1);
        assertThrows(ResponseStatusException.class,()->s.review(b.id(),3,review));
        s.chat(b.id(),3,"Привет");
        var again=open();
        assertEquals("Привет",again.chat(b.id(),-1,null).get(0).text());
        assertFalse(again.quote(1,d,d.plusDays(2)).available());
        again.confirm(b.id());
        assertNotNull(again.view(b.id()).house());
        again.review(b.id(),3,review);
        assertThrows(ResponseStatusException.class,()->again.review(b.id(),3,review));
        assertEquals(1,open().reviews(1).size());
    }

    @Test void prepaymentSetWhenPublishingAndPreservedOnEdit() {
        var service=open();
        var geo=new GeoService("",true);
        geo.find("Эркиндик",true);
        java.util.function.BiFunction<Long,Double,Listing> save=(id,pct)->service.edit(
            new StayService.Edit(id,"Студия у парка","Центр",1,2,2500,2500,false,false,
                "demo2","","",java.util.List.of(),null,pct),42,"Хозяин","0700123456",geo);
        for(double bad : new double[]{-1, 100.1, 12.5, 101})
            assertThrows(ResponseStatusException.class,()->save.apply(null,bad));
        long id=save.apply(null,20.0).id();
        var d=LocalDate.now(StayService.BISHKEK).plusDays(12);
        assertEquals(20,open().quote(id,d,d.plusDays(2)).percent());
        save.apply(id,null);
        var booking=service.request(new BookingRequest(id,d,d.plusDays(2),1,"Гость","0700123456","",false),3);
        assertEquals(1000,service.view(booking.id()).settlement().amount());
        save.apply(id,0.0);
        assertEquals(0,open().quote(id,d,d.plusDays(2)).percent());
        assertEquals(20,service.view(booking.id()).settlement().percent());
    }

    @Test void legacyListingNeedsHouseAndOwner(){
        var s=open();
        var geo=new GeoService("",true);
        assertThrows(ResponseStatusException.class,()->s.listing(14));
        assertFalse(s.points().containsKey(14L));
        var edit=new StayService.Edit(14L,"Квартира в центре","Центр",2,3,2200,2500,
                true,true,"demo2","этаж 3","",java.util.List.of("Стиральная машина"),
                new kg.hackbishkek.shortstay.model.Listing.Profile(45,"Диван","3 из 5",null,0,
                        "14:00","12:00",true,false,false,false,true,null,null,"Тишина после 22:00"),25.0);
        assertThrows(ResponseStatusException.class,()->s.edit(edit,-1,"Хозяин","0700123456",geo));
        geo.find("Эркиндик",true);
        assertThrows(ResponseStatusException.class,()->s.edit(edit,7,"Другой","0700123456",geo));
        s.edit(edit,-1,"Хозяин","0700123456",geo);
        var restored=open();
        assertTrue(restored.points().containsKey(14L));
        assertEquals(edit.profile(),restored.listing(14L).profile());
        assertTrue(restored.listing(14L).amenities().contains("Стиральная машина"));
    }
    @Test void personalFavoritesAndPrivateChatFilesSurviveReload() {
        var s = open();
        s.favorite(3,1,true);
        s.favorite(3,1,true);
        assertTrue(s.favorites(4).isEmpty());
        var b = send(s);
        byte[] bytes = "Домофон".getBytes(java.nio.charset.StandardCharsets.UTF_8);
        var line = s.upload(b.id(),3,"","заезд.txt",bytes).get(0);
        assertThrows(ResponseStatusException.class,()->s.download(b.id(),4,line.file().id()));
        assertThrows(ResponseStatusException.class,()->s.upload(b.id(),4,"","a.txt",bytes));
        assertThrows(ResponseStatusException.class,()->s.upload(b.id(),3,"","a.jpg",bytes));
        assertThrows(ResponseStatusException.class,()->s.upload(b.id(),3,"","a.exe",bytes));
        var again = open();
        assertEquals(1,again.favorites(3).size());
        again.favorite(3,1,false);
        assertTrue(again.favorites(3).isEmpty());
        assertTrue(again.conversations(4).isEmpty());
        assertEquals(line.file(),again.conversations(-1).get(0).last().file());
        assertEquals(b.id(),again.conversations(3).get(0).code());
        assertArrayEquals(bytes,again.download(b.id(),-1,line.file().id()));
    }

    @Test void confirmedCancellationDeadlineUsesBishkekDates() {
        var s=open();
        var today=LocalDate.now(StayService.BISHKEK);
        for (int days : new int[]{2,1}) {
            var d=today.plusDays(days);
            var b=s.request(new BookingRequest(13,d,d.plusDays(1),1,"Гость","0700123456","",false),3);
            s.confirm(b.id());
            if(days==2)assertEquals(BookingStatus.CANCELLED,s.cancelByGuest(b.id()).status());
            else assertThrows(ResponseStatusException.class,()->s.cancelByGuest(b.id()));
            assertEquals(days==2,s.quote(13,d,d.plusDays(1)).available());
        }
    }

    private Booking send(StayService s) {
        var d=LocalDate.now(StayService.BISHKEK).plusDays(40);
        return s.request(new BookingRequest(1,d,d.plusDays(2),1,"Гость","0700123456","",false),3);
    }

    @Test void notificationsArePrivateAndDurable(){
        var s=open();
        Booking b=send(s);
        assertEquals("PENDING",s.notifications(3).get(0).kind());
        assertTrue(s.notifications(-1).get(0).host());
        assertTrue(s.notifications(4).isEmpty());
        s.chat(b.id(),3,"Можно пораньше?");
        assertEquals(1,s.notifications(3).size());
        assertEquals("Можно пораньше?",s.notifications(-1).get(0).detail());
        s.chat(b.id(),-1,"Да");
        assertEquals("Да",s.notifications(3).get(0).detail());
        assertEquals(2,s.notifications(-1).size());
        s.confirm(b.id());
        s.markRead(3,java.util.Set.of(1L,2L));
        var after=open();
        assertEquals("CONFIRMED",after.notifications(3).get(0).kind());
        assertEquals(1,after.notifications(3).stream().filter(n->!n.read()).count());
        assertEquals(3,after.notifications(-1).stream().filter(n->!n.read()).count());
        assertEquals(0,after.notifications(4).size());
        assertThrows(ResponseStatusException.class,()->after.decline(b.id()));
        assertEquals(3,after.notifications(3).size());
    }

    @Test void declineCancellationAndTimeoutNotifyBothOnce(){
        var s=open();
        s.decline(send(s).id());
        s.cancelByGuest(send(s).id());
        var quick=new StayService(new LogNotifier(),-1);
        quick.initStore(db,new ObjectMapper().findAndRegisterModules(),true);
        send(quick);
        quick.expireOverdue();
        quick.expireOverdue();
        for(long uid : new long[]{-1,3}){
            assertEquals(java.util.List.of("EXPIRED","PENDING","CANCELLED","PENDING","DECLINED","PENDING"),
                quick.notifications(uid).stream().map(StayService.Notice::kind).toList());
        }
    }

    @Test void existingSnapshotWithoutInboxesCanReceiveNotifications() throws Exception {
        var s=open();
        var json=new ObjectMapper();
        var data=(com.fasterxml.jackson.databind.node.ObjectNode)json.readTree(db.queryForObject(
            "select payload from stay_state where id=1",String.class));
        data.remove("inboxes");
        db.update("update stay_state set payload=? where id=1",data.toString());
        var migrated=open();
        assertTrue(migrated.notifications(3).isEmpty());
        send(migrated);
        assertEquals(1,open().notifications(3).size());
    }
    @Test void activeBookingsProtectListing(){
        var s=open();
        var b=send(s);
        for(var action:java.util.List.of(HIDE,DELETE)){
            assertEquals(409,assertThrows(ResponseStatusException.class,()->s.changeListing(1,-1,action)).getStatusCode().value());
        }
        s.confirm(b.id());
        for(var action:java.util.List.of(HIDE,DELETE)){
            assertEquals(409,assertThrows(ResponseStatusException.class,()->s.changeListing(1,-1,action)).getStatusCode().value());
        }
        assertTrue(open().points().containsKey(1L));
    }

    @Test void hiddenListingIsPrivateUntilPublished(){
        var s=open();
        assertThrows(ResponseStatusException.class,()->s.changeListing(1,44,HIDE));
        assertThrows(ResponseStatusException.class,()->s.changeListing(1,44,DELETE));
        assertThrows(ResponseStatusException.class,()->s.changeListing(14,-1,PUBLISH));
        s.changeListing(1,-1,HIDE);
        var hidden=open();
        assertFalse(hidden.points().containsKey(1L));
        assertThrows(ResponseStatusException.class,()->hidden.listing(1));
        assertThrows(ResponseStatusException.class,()->send(hidden));
        assertTrue(hidden.owned(-1).stream().anyMatch(row->((Listing)row.get("listing")).id()==1));
        hidden.changeListing(1,-1,PUBLISH);
        assertEquals(1,open().listing(1).id());
    }

    @Test void removedListingRetainsTransactionHistory(){
        var s=open();
        var b=send(s);
        s.chat(b.id(),3,"Спасибо");
        s.decline(b.id());
        s.changeListing(1,-1,DELETE);
        var again=open();
        assertFalse(again.points().containsKey(1L));
        assertTrue(again.owned(-1).stream().noneMatch(row->((Listing)row.get("listing")).id()==1));
        assertThrows(ResponseStatusException.class,()->again.changeListing(1,-1,PUBLISH));
        assertThrows(ResponseStatusException.class,()->again.listing(1));
        assertEquals(1,again.mine(3,false).size());
        assertEquals(1,again.mine(-1,true).size());
        assertEquals("Спасибо",again.chat(b.id(),-1,null).get(0).text());
        assertFalse(again.similar(b.id(),5).isEmpty());
    }
}
