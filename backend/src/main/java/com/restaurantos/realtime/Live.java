package com.restaurantos.realtime;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.restaurantos.auth.AccessResolver;
import com.restaurantos.auth.Ctx;
import com.restaurantos.auth.JwtService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.server.ServerHttpRequest;
import org.springframework.http.server.ServerHttpResponse;
import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;
import org.springframework.web.socket.*;
import org.springframework.web.socket.config.annotation.EnableWebSocket;
import org.springframework.web.socket.config.annotation.WebSocketConfigurer;
import org.springframework.web.socket.config.annotation.WebSocketHandlerRegistry;
import org.springframework.web.socket.handler.TextWebSocketHandler;
import org.springframework.web.socket.server.HandshakeInterceptor;
import org.springframework.web.util.UriComponentsBuilder;

import java.io.IOException;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Realtime push. Each device opens /ws?token=..&outlet=.. and receives small "something changed" events
 * for its outlet; clients refetch through the normal (permission-checked) REST API, so no data leaks here.
 * Events are sent only after the database transaction commits.
 */
@Configuration
@EnableWebSocket
public class Live implements WebSocketConfigurer {
    private static final Logger log = LoggerFactory.getLogger(Live.class);

    /** topic: orders | kitchen | tables | menu */
    public record Event(UUID outletId, String topic, UUID orderId) {}

    @Component
    public static class Publisher {
        private final ApplicationEventPublisher events;
        public Publisher(ApplicationEventPublisher events) { this.events = events; }
        public void send(UUID outletId, String topic, UUID orderId) { events.publishEvent(new Event(outletId, topic, orderId)); }
    }

    private final Map<UUID, Set<WebSocketSession>> byOutlet = new ConcurrentHashMap<>();
    private final ObjectMapper json = new ObjectMapper();
    private final JwtService jwt;
    private final AccessResolver access;
    private final String[] origins;

    public Live(JwtService jwt, AccessResolver access, @Value("${app.cors-origins}") String origins) {
        this.jwt = jwt;
        this.access = access;
        this.origins = origins.split(",");
    }

    @Override
    public void registerWebSocketHandlers(WebSocketHandlerRegistry r) {
        r.addHandler(new Handler(), "/ws").addInterceptors(new Auth()).setAllowedOrigins(origins);
    }

    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT, fallbackExecution = true)
    public void onEvent(Event e) {
        var sessions = byOutlet.get(e.outletId());
        if (sessions == null) return;
        String msg;
        try { msg = json.writeValueAsString(Map.of("topic", e.topic(), "orderId", e.orderId() == null ? "" : e.orderId().toString())); }
        catch (IOException ex) { return; }
        for (WebSocketSession s : sessions) {
            try { synchronized (s) { if (s.isOpen()) s.sendMessage(new TextMessage(msg)); } }
            catch (Exception ex) { log.debug("ws send failed: {}", ex.getMessage()); }
        }
    }

    class Auth implements HandshakeInterceptor {
        @Override
        public boolean beforeHandshake(ServerHttpRequest req, ServerHttpResponse res, WebSocketHandler h, Map<String, Object> attrs) {
            var q = UriComponentsBuilder.fromUri(req.getURI()).build().getQueryParams();
            UUID userId = jwt.verify(q.getFirst("token"));
            if (userId == null) return false;
            try {
                Ctx ctx = access.resolve(userId, q.getFirst("outlet"));
                if (ctx == null || ctx.outletId() == null) return false;
                attrs.put("outlet", ctx.outletId());
                return true;
            } catch (AccessResolver.OutletDenied e) {
                return false;
            }
        }

        @Override
        public void afterHandshake(ServerHttpRequest req, ServerHttpResponse res, WebSocketHandler h, Exception e) {}
    }

    class Handler extends TextWebSocketHandler {
        @Override
        public void afterConnectionEstablished(WebSocketSession s) {
            byOutlet.computeIfAbsent((UUID) s.getAttributes().get("outlet"), k -> ConcurrentHashMap.newKeySet()).add(s);
        }

        @Override
        public void afterConnectionClosed(WebSocketSession s, CloseStatus status) {
            var set = byOutlet.get((UUID) s.getAttributes().get("outlet"));
            if (set != null) set.remove(s);
        }

        @Override
        protected void handleTextMessage(WebSocketSession s, TextMessage m) throws IOException {
            if ("ping".equals(m.getPayload())) synchronized (s) { s.sendMessage(new TextMessage("pong")); }
        }
    }
}
