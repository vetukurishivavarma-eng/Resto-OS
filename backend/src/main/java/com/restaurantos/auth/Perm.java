package com.restaurantos.auth;

/** Fine-grained permissions. Roles carry defaults; owners can grant extras per person. */
public enum Perm {
    ORDER_TAKE,         // create orders, add items, send KOT, request bill
    ORDER_ITEM_REMOVE,  // remove an item that the kitchen already received
    TABLE_TRANSFER,
    ORDER_CANCEL,
    ORDER_VIEW_ALL,     // order history across the outlet
    KITCHEN_OPERATE,
    BILL_SETTLE,        // generate bill, record payments, reprint
    DISCOUNT_APPLY,
    BILL_EDIT,          // change an order after its bill/invoice was issued
    REFUND,
    REPORTS_VIEW,       // sales and financial reports
    MENU_MANAGE,
    STAFF_MANAGE,
    SETUP_MANAGE,       // restaurant, outlets, taxes, tables
    INVENTORY_MANAGE,   // ingredients, recipes, stock, wastage, counts, transfers
    PURCHASE_MANAGE,    // suppliers, purchase orders, goods receipts
    PURCHASE_APPROVE    // approve purchase orders, record supplier payments
}
