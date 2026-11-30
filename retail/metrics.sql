CREATE VIEW category_kpis AS
SELECT category,
       COUNT(*) AS orders,
       SUM(sales) / 100.0 AS sales_usd,
       SUM(profit) / 100.0 AS profit_usd,
       SUM(profit) * 1.0 / NULLIF(SUM(sales), 0) AS margin
FROM orders
GROUP BY category;

CREATE VIEW discount_kpis AS
SELECT discount,
       COUNT(*) AS orders,
       SUM(sales) / 100.0 AS sales_usd,
       SUM(profit) / 100.0 AS profit_usd,
       SUM(profit) * 1.0 / NULLIF(SUM(sales), 0) AS margin
FROM orders
GROUP BY discount;
