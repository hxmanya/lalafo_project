package kg.hackbishkek.shortstay.web;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import javax.imageio.ImageIO;
import javax.imageio.stream.MemoryCacheImageInputStream;
import org.springframework.http.HttpStatus;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

final class ListingPhoto {
    // The browser normalizes photos to JPEG. Re-encode before serving any user content.
    static byte[] decode(MultipartFile file) {
        try (var input = new MemoryCacheImageInputStream(file.getInputStream())) {
            var reader = ImageIO.getImageReadersByFormatName("JPEG").next();
            try {
                reader.setInput(input);
                if (reader.getWidth(0)>1920 || reader.getHeight(0)>1920) throw new IOException();
                var image=reader.read(0);
                var output=new ByteArrayOutputStream();
                if (!ImageIO.write(image,"jpeg",output)) throw new IOException();
                return output.toByteArray();
            } finally { reader.dispose(); }
        } catch (IOException | IllegalArgumentException e) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"Не удалось прочитать фото. Выберите другое изображение.");
        }
    }
}
