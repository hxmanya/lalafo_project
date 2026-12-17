
package kg.hackbishkek.shortstay.dto;

public record AuthResponse(
        String token,
        String tokenType,
        Long userId,
        String name,
        String email,
        String phone
) {}
