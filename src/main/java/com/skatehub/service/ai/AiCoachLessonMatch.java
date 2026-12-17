package com.skatehub.service.ai;

import java.net.URI;
import java.util.regex.Pattern;

final class AiCoachLessonMatch {

    private static final Pattern FOOT_BRAKE = Pattern.compile("脚刹|脚煞|foot[\\s-]+brak(?:e|ing)", Pattern.CASE_INSENSITIVE);
    private static final Pattern GENERIC_PATH = Pattern.compile("/?(?:en|home|index(?:\\.html)?|videos?|search)?/?",
            Pattern.CASE_INSENSITIVE);

    private AiCoachLessonMatch() {
    }

    static boolean footBrake(String text) {
        return text != null && FOOT_BRAKE.matcher(text).find();
    }

    static boolean unavailableSource(String url) {
        if (url == null || url.isBlank()) return true;
        try {
            URI value = URI.create(url.trim());
            String path = value.getPath();
            return path == null || GENERIC_PATH.matcher(path).matches()
                    || (value.getScheme() != null && !"http".equalsIgnoreCase(value.getScheme()) && !"https".equalsIgnoreCase(value.getScheme()));
        } catch (IllegalArgumentException ignored) {
            return true;
        }
    }
}
