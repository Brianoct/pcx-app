-- La tienda de Santa Cruz se mudó a Calle Río Apere, Local N° 8 (diciembre
-- 2026). El envío local se calcula desde el punto de la tienda: se mueve el
-- origen al local nuevo. Los anillos de distancia y sus precios no cambian.
UPDATE local_delivery_settings
SET origin_lat = -17.754720,
    origin_lng = -63.165715,
    updated_at = NOW()
WHERE city = 'Santa Cruz';
