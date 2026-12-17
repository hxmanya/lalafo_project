
package kg.hackbishkek.shortstay.dto;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record RegisterRequest(

        @NotBlank(message = "Имя обязательно")
        @Size(max = 100, message = "Имя слишком длинное")
        String name,

        @NotBlank(message = "Email обязателен")
        @Email(message = "Некорректный email")
        @Size(max = 150)
        String email,

        @NotBlank(message = "Телефон обязателен")
        @Size(max = 30)
        String phone,

        @NotBlank(message = "Пароль обязателен")
        @Size(min = 8, max = 72, message = "Пароль должен содержать от 8 до 72 символов")
        String password

) {}
