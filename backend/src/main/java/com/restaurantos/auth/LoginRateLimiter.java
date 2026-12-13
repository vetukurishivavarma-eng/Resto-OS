package com.restaurantos.auth;

import com.restaurantos.common.ApiException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;

import java.util.ArrayDeque;
import java.util.Deque;
import java.util.concurrent.ConcurrentHashMap;

/** 10 attempts per 5 minutes per (IP, username). ponytail: in-memory, per instance; move to Redis/DB if we run >1 instance. */
@Component
public class LoginRateLimiter {
    private static final int MAX = 10;
    private static final long WINDOW_MS = 5 * 60_000;
    private final ConcurrentHashMap<String, Deque<Long>> hits = new ConcurrentHashMap<>();

    public void check(String ip, String username) {
        long now = System.currentTimeMillis();
        Deque<Long> q = hits.computeIfAbsent(ip + "|" + username.toLowerCase(), k -> new ArrayDeque<>());
        synchronized (q) {
            while (!q.isEmpty() && now - q.peekFirst() > WINDOW_MS) q.pollFirst();
            if (q.size() >= MAX)
                throw new ApiException(HttpStatus.TOO_MANY_REQUESTS, "RATE_LIMITED", "Too many attempts. Wait a few minutes and try again.");
            q.addLast(now);
        }
        if (hits.size() > 50_000) hits.clear(); // crude memory cap
    }
}
