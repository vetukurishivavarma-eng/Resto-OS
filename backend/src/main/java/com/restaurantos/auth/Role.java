package com.restaurantos.auth;

import java.util.EnumSet;
import java.util.Set;

import static com.restaurantos.auth.Perm.*;

public enum Role {
    OWNER(EnumSet.allOf(Perm.class)),
    MANAGER(EnumSet.complementOf(EnumSet.of(SETUP_MANAGE))),
    CASHIER(EnumSet.of(ORDER_TAKE, ORDER_VIEW_ALL, BILL_SETTLE)),
    WAITER(EnumSet.of(ORDER_TAKE)),
    KITCHEN(EnumSet.of(KITCHEN_OPERATE));

    public final Set<Perm> defaults;

    Role(Set<Perm> defaults) { this.defaults = defaults; }
}
