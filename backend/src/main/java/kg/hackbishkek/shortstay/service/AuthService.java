
package kg.hackbishkek.shortstay.service;

import kg.hackbishkek.shortstay.dto.AuthResponse;
import kg.hackbishkek.shortstay.dto.LoginRequest;
import kg.hackbishkek.shortstay.dto.RegisterRequest;
import kg.hackbishkek.shortstay.entity.UserEntity;
import kg.hackbishkek.shortstay.repository.UserRepository;

import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.util.Locale;

@Service
public class AuthService {

    private final UserRepository userRepository;
    private final PasswordEncoder passwordEncoder;
    private final JwtService jwtService;

    public AuthService(
            UserRepository userRepository,
            PasswordEncoder passwordEncoder,
            JwtService jwtService
    ) {
        this.userRepository = userRepository;
        this.passwordEncoder = passwordEncoder;
        this.jwtService = jwtService;
    }

    @Transactional
    public AuthResponse register(RegisterRequest request) {
        String email = request.email().trim().toLowerCase(Locale.ROOT);
        String phone = StayService.normalizePhone(request.phone());

        if (userRepository.existsByEmailIgnoreCase(email)) {
            throw new ResponseStatusException(
                    HttpStatus.CONFLICT,
                    "Этот email уже зарегистрирован"
            );
        }

        if (userRepository.existsByPhone(phone)) {
            throw new ResponseStatusException(
                    HttpStatus.CONFLICT,
                    "Этот телефон уже зарегистрирован"
            );
        }

        UserEntity user = UserEntity.create();
        user.setName(request.name().trim());
        user.setEmail(email);
        user.setPhone(phone);
        user.setPasswordHash(passwordEncoder.encode(request.password()));

        UserEntity savedUser = userRepository.save(user);

        String token = jwtService.generateToken(savedUser.getId());

        return createResponse(savedUser, token);
    }

    public AuthResponse login(LoginRequest request) {
        String identifier = request.identifier().trim();

        UserEntity user;

        if (identifier.contains("@")) {
            user = userRepository.findByEmailIgnoreCase(identifier)
                    .orElseThrow(() ->
                            new ResponseStatusException(
                                    HttpStatus.UNAUTHORIZED,
                                    "Неверный email или пароль"
                            ));
        } else {
            user = userRepository.findByPhone(StayService.normalizePhone(identifier))
                    .orElseThrow(() ->
                            new ResponseStatusException(
                                    HttpStatus.UNAUTHORIZED,
                                    "Неверный email или пароль"
                            ));
        }

        if (!passwordEncoder.matches(
                request.password(),
                user.getPasswordHash()
        )) {
            throw new ResponseStatusException(
                    HttpStatus.UNAUTHORIZED,
                    "Неверный email или пароль"
            );        }

        String token = jwtService.generateToken(user.getId());

        return createResponse(user, token);
    }

    private AuthResponse createResponse(UserEntity user, String token) {
        return new AuthResponse(
                token,
                "Bearer",
                user.getId(),
                user.getName(),
                user.getEmail(),
                user.getPhone()
        );
    }
}
