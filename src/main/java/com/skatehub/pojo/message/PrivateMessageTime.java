package com.skatehub.pojo.message;

import com.fasterxml.jackson.core.JsonGenerator;
import com.fasterxml.jackson.databind.JsonSerializer;
import com.fasterxml.jackson.databind.SerializerProvider;

import java.io.IOException;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;

// Private DATETIME columns store Shanghai wall time, independent of the JVM default zone.
public final class PrivateMessageTime extends JsonSerializer<LocalDateTime> {
    private static final ZoneId SHANGHAI = ZoneId.of("Asia/Shanghai");

    public static LocalDateTime now() {
        return LocalDateTime.now(SHANGHAI).withNano(0);
    }

    @Override
    public void serialize(LocalDateTime value, JsonGenerator out, SerializerProvider provider) throws IOException {
        out.writeString(value.atZone(SHANGHAI).format(DateTimeFormatter.ISO_OFFSET_DATE_TIME));
    }
}
