package kg.hackbishkek.shortstay;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.scheduling.annotation.EnableScheduling;

@SpringBootApplication
@EnableScheduling // таймер: заявки без ответа хозяина истекают
public class ShortStayApplication {
    public static void main(String[] args) {
        SpringApplication.run(ShortStayApplication.class, args);
    }
}
