# 🧾 Airtm Fiscal Panel — Web App Pura (Sin Streamlit ni Servidores)

Panel fiscal y contable 100% en **HTML + JavaScript** para llevar tus declaraciones de **España (AEAT)** y **Perú (SUNAT)** en una página aparte, sincronizado con las **mismas tarifas fijas de Airtm Pro Analytics** y acceso directo a tu carpeta de Google Drive.

## Ventajas (Cero Streamlit, Cero Instalaciones)
- **Abre al instante:** Solo haz doble clic en `index.html` en tu PC (o publícalo en **GitHub Pages** / **Vercel** en 1 clic).
- **100% privado:** Tu `activity-history.csv` se procesa localmente dentro de tu navegador y **nunca se sube a ningún servidor** ni a GitHub (`.gitignore` bloquea `*.csv`, `*.xlsx`, `*.pdf`).
- **Motor FIFO completo en EUR:** Calcula Casillas 1800–1814, 0027 y 0304 de Renta WEB, Simulador IRPF (con mínimo personal de 5.550 € por art. 56.2 LIRPF) y exporta `detalle_fifo.csv` + `resumen_mensual.csv`.
- **Tarifas Fijas de Airtm Pro:** Editables y guardadas automáticamente en tu navegador (`localStorage`).
- **Compatible con Google Sheets CSV:** Si publicas tu hoja como CSV o arrastras el archivo desde tu carpeta de Drive, se actualiza en 1 segundo.
