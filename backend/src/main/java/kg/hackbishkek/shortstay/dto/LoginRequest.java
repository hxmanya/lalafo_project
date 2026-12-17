
package kg.hackbishkek.shortstay.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record LoginRequest(

        @NotBlank(message = "Введите email или номер телефона")
        @Size(max = 150)
        String identifier,

        @NotBlank(message = "Введите пароль")
        String password

) {}
