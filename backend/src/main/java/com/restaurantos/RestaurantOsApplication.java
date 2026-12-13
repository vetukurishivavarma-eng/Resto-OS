package com.restaurantos;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.data.jpa.repository.config.EnableJpaRepositories;

@SpringBootApplication
// Repositories live as nested interfaces inside their entity class: one file per table.
@EnableJpaRepositories(considerNestedRepositories = true)
public class RestaurantOsApplication {
    public static void main(String[] args) {
        SpringApplication.run(RestaurantOsApplication.class, args);
    }
}
