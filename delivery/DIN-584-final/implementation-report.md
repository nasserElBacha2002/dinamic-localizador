# DIN-584 — Correcciones finales y seed del catálogo comercial

Estado: READY_FOR_PR

La rama `DIN-584` está adelante de `origin/main` (`887c53c5a`) por los commits `4b3766ffd` y `000fa6d59`, más el trabajo sin commit de esta corrección. No hizo falta merge: `main` no tiene commits que la rama no tenga. El diff efectivo contra `main` no reintroduce DIN-583.

No se hizo merge del PR, no se desplegó, no se ejecutó el seed en producción, no se habilitó el registro público y no se activaron recordatorios reales.

## Qué quedó cerrado

- Los recordatorios consultan la modalidad vigente. No avisan por un término histórico de una empresa convertida, exenta o con la prueba extendida. La reserva es un insert único (`RESERVED`). El dry-run no inserta. Un rechazo SMTP libera la reserva. Un fallo incierto la deja en `UNCERTAIN` y no se marca como entregado. El HTML de la empresa se escapa.
- El banner de prueba activa y vencida abre «Solicitar contratación» sobre la empresa actual, reutilizando el contacto comercial. No hay pagos ni tarjeta.
- La UI de prueba vencida usa `useCommercialOperationalPolicy`. Bloquea altas e importaciones nuevas y deja consultas, exportaciones y el cierre de una llegada ya registrada. El backend sigue autorizando.
- El registro público muestra éxito solo con estado `ACTIVATED`. Las rutas de verificación del backend coinciden con `/registro/prueba-gratis` y `/registro/verificar-prueba`.
- La landing consume el catálogo del backend. No hay una segunda tarjeta de prueba hardcodeada. La prueba reutiliza `DINAMIC_TRIAL_15D`. «Plan a medida» es `PLAN_A_MEDIDA`, sin precio inventado.

## Comandos npm del seed

Desde `backend/`:

```bash
npm run seed:commercial-catalog:preview
BILLING_COMMERCIAL_CATALOG_SEED_CONFIRM=APPLY_LOCAL npm run seed:commercial-catalog:local
BILLING_COMMERCIAL_CATALOG_SEED_CONFIRM=APPLY_LOCAL BILLING_COMMERCIAL_CATALOG_SEED_PURGE=PURGE_LOCAL_UNREFERENCED npm run seed:commercial-catalog:local:purge
NODE_ENV=production BILLING_COMMERCIAL_CATALOG_SEED_CONFIRM=APPLY_PRODUCTION_NON_DESTRUCTIVE npm run seed:commercial-catalog:production
```

El seed no envía correos, no cambia `PUBLIC_TRIAL_REGISTRATION_ENABLED` y no habilita checkout. La limpieza física está rechazada si el target o `NODE_ENV` es producción. El apply de producción también exige `NODE_ENV=production`; sin eso el comando sale antes de conectar. Esa negativa se comprobó en esta máquina.

## Catálogo local

Base: `dinamic_attendance` en localhost. No es la base descartable de tests.

Antes del apply:

| Código | Visible | Acción prevista |
| --- | --- | --- |
| PRUEBA-PERSONALIZADO | no | unchanged (ya inactivo) |
| CUSTOM | no | unpublish-and-deactivate |
| PRUEBA | no | unchanged (referenciado) |
| STANDARD | sí | unpublish-and-deactivate (referenciado, no se borra) |
| DINAMIC_TRIAL_15D | no existía | upsert-public |
| PLAN_A_MEDIDA | no existía | upsert-public |

El seed de la prueba también crea `LANZAMIENTO`. En el mismo apply quedó despublicado y desactivado. Tiene precios, así que no se eliminó.

Después del primer apply, y otra vez en el segundo:

- Públicos: `Prueba gratuita` (`DINAMIC_TRIAL_15D`, USD 0, 15 días, 10 colaboradores, 3 ubicaciones, sin tarjeta, cupos WhatsApp 15/45 turnos y 25/75 salientes, `registrationAvailable: false`) y `Plan a medida` (`PLAN_A_MEDIDA`, sin precio).
- Segunda ejecución: los mismos ids (`840AB864-2A5C-4D60-BBFA-937C7CD651F7` y `FD00CC22-FC19-482C-9604-39F79FB362CC`). Sin duplicados.
- Desactivados y despublicados: `CUSTOM`, `STANDARD`, `LANZAMIENTO`.
- Sin cambio: `PRUEBA-PERSONALIZADO` (inactivo, sin referencias) y `PRUEBA` (inactivo, referenciado).
- Eliminados físicamente: ninguno. No se corrió el purge.

`GET /api/public/commercial/catalog` en el API local (`:3004`) devolvió exactamente esas dos ofertas.

## Seed en producción, más adelante

No se ejecutó. Cuando haya una autorización de despliegue, desde `backend/` con las credenciales de esa base:

```bash
NODE_ENV=production BILLING_COMMERCIAL_CATALOG_SEED_CONFIRM=APPLY_PRODUCTION_NON_DESTRUCTIVE npm run seed:commercial-catalog:production
```

Ese modo crea o actualiza `DINAMIC_TRIAL_15D` y `PLAN_A_MEDIDA` por código, despublica el resto y no los desactiva ni los borra. No toca exenciones, suscripciones, registro público ni cobros.

Variables: las `DB_*` de la base destino, `NODE_ENV=production` y `BILLING_COMMERCIAL_CATALOG_SEED_CONFIRM=APPLY_PRODUCTION_NON_DESTRUCTIVE`. El purge local, si alguna vez se usa fuera de producción, además pide `BILLING_COMMERCIAL_CATALOG_SEED_PURGE=PURGE_LOCAL_UNREFERENCED`.

El registro público sigue apagado con `PUBLIC_TRIAL_REGISTRATION_ENABLED=false`. Los recordatorios siguen apagados (`BILLING_TRIAL_REMINDER_WORKER_ENABLED=false`) y en dry-run (`BILLING_TRIAL_REMINDER_DRY_RUN=true`).

## Validación visual

Capturas en `delivery/DIN-584-final/screenshots/`.

- Landing escritorio y móvil: las dos ofertas, límites vivos de la prueba, CTA de registro oculto, «Contactar ventas» y «Solicitar una demo».
- Registro escritorio y móvil: aviso «Registro no disponible», coherente con el backend apagado.
- Administración comercial y banner dentro de la app: no se abrieron. La ruta de administración redirige a login y no se ingresaron credenciales. El banner y la política de solo lectura quedaron cubiertos por tests de componente.

## Bloqueadores

Ninguno para el PR.

Efecto local a tener en cuenta: `STANDARD` y `LANZAMIENTO` quedaron inactivos en `dinamic_attendance`. Las suscripciones y precios siguen. No se borraron empresas, asistencias ni historial.
