package com.skatehub;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.scheduling.annotation.EnableScheduling;

@SpringBootApplication
@EnableScheduling
public class SkateHubApplication {

    public static void main(String[] args) {
        SpringApplication.run(SkateHubApplication.class, args);
    }
}
