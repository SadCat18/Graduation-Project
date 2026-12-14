package com.skatehub.service;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

import static org.assertj.core.api.Assertions.assertThat;

class PrivateArchiveTest {
    @TempDir Path temp;

    private boolean valid(String ext, String extra, String content, String... directories) throws IOException {
        Path file = temp.resolve("synthetic." + ext);
        try (var zip = new ZipOutputStream(Files.newOutputStream(file))) {
            if ("docx".equals(ext)) {
                add(zip, "[Content_Types].xml", "wordprocessingml.document.main+xml");
                add(zip, "_rels/.rels", "<Relationships/>");
                add(zip, "word/document.xml", "<document/>");
            } else {
                add(zip, "notes.txt", "notes");
            }
            for (String dir : directories) add(zip, dir, "");
            add(zip, extra, content);
        }
        return PrivateArchive.valid(file, ext);
    }

    private void add(ZipOutputStream zip, String name, String content) throws IOException {
        zip.putNextEntry(new ZipEntry(name));
        zip.write(content.getBytes(StandardCharsets.UTF_8));
        zip.closeEntry();
    }

    @Test
    void acceptsMixedOfficeDirectoriesButNotOrdinaryZip() throws IOException {
        assertThat(valid("docx", "word/theme/theme1.xml", "<theme/>", "word\\theme/", "word\\_rels/")).isTrue();
        assertThat(valid("zip", "word\\theme/", "")).isFalse();
        assertThat(valid("zip", "word/theme/", "")).isTrue();
    }

    @Test
    void rejectsInvalidPathsAndNormalizedDuplicates() throws IOException {
        for (String name : List.of("\\word/", "/word/", "C:\\word/", "word\\../", ".\\word/",
                "word\\.\\theme/", "word\\\\theme/", "word\\bad\n/", "word\\bad\u200B/")) {
            assertThat(valid("docx", name, "")).as(name).isFalse();
        }
        assertThat(valid("docx", "word\\theme/", "", "WORD/theme/")).isFalse();
    }

    @Test
    void rejectsDirectoryPayloadsBackslashFilesAndMacros() throws IOException {
        assertThat(valid("docx", "word\\theme/", "payload")).isFalse();
        assertThat(valid("docx", "word\\part.xml", "<part/>")).isFalse();
        assertThat(valid("docx", "word/vbaProject.bin", "macro", "word\\theme/")).isFalse();
    }
}
