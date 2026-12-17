package kg.hackbishkek.shortstay.web;

import jakarta.validation.Valid;
import kg.hackbishkek.shortstay.dto.*;
import kg.hackbishkek.shortstay.service.*;
import org.springframework.web.bind.annotation.*;
@RestController
@RequestMapping("/api/auth")
public record AuthController(AuthService auth) {
    @PostMapping("/register")
    public AuthResponse register(@Valid @RequestBody RegisterRequest r) { return auth.register(r); }

    @PostMapping("/login")
    public AuthResponse login(@Valid @RequestBody LoginRequest r) { return auth.login(r); }

}
