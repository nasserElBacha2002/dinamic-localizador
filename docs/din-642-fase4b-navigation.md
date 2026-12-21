# DIN-642 Fase 4B — Navegación comercial y financiera

## Secciones del menú lateral

| Sección | Ítems |
|--------|--------|
| Mi empresa | Configuración, Usuarios de empresa (permiso), Plan y facturación |
| Administración de plataforma | Empresas, Gestión comercial, Marketing (blog), Infraestructura |
| Mi cuenta | Seguridad |

Los permisos no cambiaron: solo `isPlatformAdmin` ve administración de plataforma; el portal de cliente sigue en `company:settings:update`.

## Rutas

| Ruta anterior | Ruta nueva / comportamiento |
|---------------|----------------------------|
| `/settings/company/financial` | Igual (UI: **Plan y facturación**) |
| `/platform/billing/catalog` | Redirige a `/platform/commercial?tab=catalog` |
| `/platform/billing/companies` | Redirige a `/platform/commercial?tab=subscriptions` (conserva query) |
| `/platform/servers` | Redirige a `/platform/infrastructure?tab=servers` |
| `/platform/observability/whatsapp` | Redirige a `/platform/infrastructure?tab=whatsapp` |
| `/platform/observability/whatsapp/costs` | Redirige a `/platform/infrastructure?tab=costs` |
| `/platform/observability/system-logs` | Redirige a `/platform/infrastructure?tab=system-logs` |
| — | `/platform/commercial` — hub con pestañas Resumen, Catálogo, Promociones, Suscripciones, Finanzas |
| — | `/platform/companies/:companyId` — ficha con General, Configuración, Usuarios, Contrato, Finanzas |

Detalle de conversaciones WhatsApp y rutas de marketing del blog se mantienen.

## Componentes reutilizados

- `CommercialCatalogPage` (solo planes; promociones en pestaña propia)
- `CommercialCatalogPromotionsPanel`
- `CompanyCommercialPage` / `CompanyFinancialAdminSection`
- `CompanyFinancialPortalPage` (portal cliente)
- `ServerStatusPage` y páginas de observabilidad (dentro de Infraestructura)

## Resumen comercial — datos omitidos

Sin API agregada no se muestran: empresas con suscripción activa, empresas en prueba, empresas adheridas a promociones (conteo único por empresa), contratos pendientes de aceptación globales, solicitudes de baja globales.