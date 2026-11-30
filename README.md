# 🎟️ Rifa 00–99

Página para vender los 100 números de una rifa y panel de administrador para confirmar pagos y hacer el sorteo.

- **Página pública:** `https://rifasolidaria-six.vercel.app` → es el link que se comparte.
- **Panel de administrador:** `https://rifasolidaria-six.vercel.app/admin.html` (también desde el botón "Acceso admin").

## Cómo funciona

1. La persona abre el link, toca uno o varios números libres y pulsa **Comprar**.
2. Escribe nombre y celular → los números quedan **apartados** (amarillo) para todos.
3. Le aparece cómo pagar (Nequi / llave, valor total) y un botón para mandar la captura por WhatsApp.
4. En el panel, el administrador ve la solicitud, revisa la captura y pulsa **Aprobar pago** → los números quedan **vendidos** (tachados) para todos. Si no paga, **Rechazar** los deja libres otra vez.
5. Si nadie confirma en las horas configuradas (24 por defecto), los números se liberan solos.
6. En **Sorteo** se elige un ganador al azar entre los vendidos, o se escribe el número que jugó la lotería.

Todo se actualiza en tiempo real.

## Configuración (una sola vez)

1. Crea un proyecto gratis en [supabase.com](https://supabase.com).
2. Abre `supabase/schema.sql`, cambia el correo de la última línea por el del administrador, y pégalo completo en **SQL Editor → New query → Run**.
3. En **Authentication → Users → Add user → Create new user** crea ese mismo correo con una contraseña (marca *Auto Confirm User*).
4. En **Authentication → Sign In / Providers** desactiva **Allow new users to sign up** (así nadie más puede crear cuentas).
5. En **Project Settings → API** copia la **Project URL** y la **anon / publishable key** y pégalas en `js/config.js`.
6. Haz push a `main`: Vercel (proyecto `rifasolidaria`) publica la página automáticamente.
7. Entra al panel → **Configuración** y llena premio, valor, Nequi, llave, WhatsApp y fecha.

Mientras `js/config.js` esté vacío la app funciona en **modo demo** (datos solo en el navegador), útil para ver el diseño.

## Seguridad

- La *anon key* es pública por diseño. La protección está en las reglas RLS: el público solo puede leer el estado de los números y apartar a través de la función `reservar_numeros`; nombres y celulares solo los ve el administrador.
- Para agregar otro administrador: créalo en Authentication y ejecuta `insert into admins (email) values ('otro@correo.com');`.

## Probar en local

```bash
npx serve .
```
