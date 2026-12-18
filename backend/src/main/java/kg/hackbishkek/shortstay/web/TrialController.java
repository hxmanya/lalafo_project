package kg.hackbishkek.shortstay.web;

import jakarta.servlet.http.HttpServletRequest;
import kg.hackbishkek.shortstay.repository.UserRepository;
import kg.hackbishkek.shortstay.service.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.HttpStatus;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/trial")
@ConditionalOnProperty(name="TRIAL_ENABLED", havingValue="true")
public class TrialController extends StayController {
    private final HttpServletRequest request;
    private final Actor host;
    private final Actor guest;

    @org.springframework.beans.factory.annotation.Autowired
    public TrialController(StayService primary, GeoService geo, JwtService jwt, HttpServletRequest request,
                           UserRepository users, @Value("${DEMO_OWNER_EMAIL:}") String email) {
        this(primary,geo,jwt,request,users,users.findByEmailIgnoreCase(email.trim())
                .map(u -> u.getId()).orElse(1L));
    }

    private TrialController(StayService primary, GeoService geo, JwtService jwt, HttpServletRequest request,
                            UserRepository users, long owner) {
        super(primary.demoWorkspace(owner),geo,jwt,request,users);
        this.request=request;
        host=new Actor(owner,"Айдана","+996700000911");
        guest=new Actor(owner==2 ? 3 : 2,"Бекзат","+996700000912");
    }

    @Override
    protected Actor actor() {
        String role=request.getHeader("X-Demo-Role");
        if ("host".equals(role)) return host;
        if ("guest".equals(role)) return guest;
        throw new ResponseStatusException(HttpStatus.UNAUTHORIZED,"Выберите демороль");
    }

    @Scheduled(fixedDelay=10000)
    public void expireTrials(){ service.expireOverdue(); }
}
