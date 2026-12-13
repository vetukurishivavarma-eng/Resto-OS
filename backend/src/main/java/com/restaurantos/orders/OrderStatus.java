package com.restaurantos.orders;

/** CREATED -> CONFIRMED (sent to kitchen) -> PREPARING -> READY -> COMPLETED (settled); CANCELLED from any open state. */
public enum OrderStatus {
    CREATED, CONFIRMED, PREPARING, READY, COMPLETED, CANCELLED;

    public boolean open() { return this != COMPLETED && this != CANCELLED; }
}
