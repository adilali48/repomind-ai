from pricing import subtotal


def total(items):
    return sum(subtotal(price, qty) for price, qty in items)
