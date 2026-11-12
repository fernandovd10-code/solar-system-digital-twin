# ☉ HELIOS // DIGITAL TWIN — Sistema Solar 3D en Tiempo Real

[![Three.js](https://img.shields.io/badge/Three.js-r160%20WebGL2-000000?style=for-the-badge&logo=threedotjs)](https://threejs.org/)
[![GLSL Shaders](https://img.shields.io/badge/Shaders-GLSL%204D%20Plasma%20%26%20Rayleigh-0ea5e9?style=for-the-badge)](#1-motor-gráfico-3d-fotorrealista-y-shaders-glsl)
[![Efemérides](https://img.shields.io/badge/Efemérides-Kepler%20J2000.0-10b981?style=for-the-badge)](#2-física-orbital-y-efemérides-j2000)
[![Netlify Status](https://img.shields.io/badge/Demo%20Live-Netlify-00C7B7?style=for-the-badge&logo=netlify)](https://helios-solar-system-3d.netlify.app)
[![Deploy to Netlify](https://www.netlify.com/img/deploy/button.svg)](https://app.netlify.com/start/deploy?repository=https://github.com/fernandovd10-code/solar-system-digital-twin)

🌐 **Demo en Vivo (Netlify):** [https://helios-solar-system-3d.netlify.app](https://helios-solar-system-3d.netlify.app)  
📦 **Repositorio Oficial (GitHub):** [https://github.com/fernandovd10-code/solar-system-digital-twin](https://github.com/fernandovd10-code/solar-system-digital-twin)

**HELIOS // DIGITAL TWIN** es un observatorio astrofísico y gemelo digital interactivo en 3D del Sistema Solar de vanguardia, desarrollado con **WebGL2 / Three.js**, **Shaders GLSL personalizados**, **Post-Procesado HDR (`UnrealBloomPass` + `ACESFilmicToneMapping`)**, **generación procedural de texturas PBR** y un solucionador numérico de la **Ecuación de Kepler (Época J2000.0)** en tiempo real.

---

## ✨ Características Principales

### 1. Motor Gráfico 3D Fotorrealista y Shaders GLSL
- **Fotosfera y Corona Solar Volumétrica (`SUN_FRAGMENT_SHADER`)**: Ruido fractal browniano (`fbm` + `snoise` 3D) para simular granulación fotosférica en ebullición, manchas solares magnéticas, oscurecimiento del limbo (*limb darkening*) y fulguraciones coronales con mezcla aditiva.
- **Dispersión Atmosférica Rayleigh (`ATMOSPHERE_FRAGMENT_SHADER`)**: Halos atmosféricos basados en efecto Fresnel y dirección del vector solar para la Tierra, Venus, Marte y gigantes gaseosos.
- **Texturas Procedurales Equirectangulares PBR (`1024×512`)**:
  - **Tierra**: Continentes con relieve topográfico, desiertos, vegetación, casquetes polares, especularidad oceánica, capa independiente de nubes dinámicas y **luces urbanas nocturnas** en el hemisferio oscuro.
  - **Júpiter y Saturno**: Bandas zonales turbulentas, **Gran Mancha Roja** ciclónica, hexágono polar de Saturno y sistema de **Anillos A, B, C, F con las Divisiones de Cassini y Encke**.
  - **Cinturón Principal de Asteroides y Cinturón de Kuiper**: **4,800 cuerpos rocosos y helados** renderizados mediante `THREE.InstancedMesh` a 60 FPS, sobre un fondo estelar de **24,000 estrellas** con clasificación espectral OBAFGKM a lo largo del plano galáctico.

### 2. Física Orbital y Efemérides J2000
- **Solucionador de la Ecuación de Kepler**: Calcula en cada fotograma la anomalía excéntrica $E$ resolviendo $E - e \sin E = M$ mediante iteración de **Newton-Raphson**, aplicando inclinación orbital ($i$) y argumento del perihelio ($\omega$).
- **Ecuación Vis-Viva en Tiempo Real**: Calcula la velocidad orbital instantánea de cada planeta según su distancia heliocéntrica actual $r$:
  $$v = \sqrt{\mu \left(\frac{2}{r} - \frac{1}{a}\right)}$$
- **Latencia de Luz DSN**: Calcula la distancia instantánea entre la Tierra y cualquier cuerpo seleccionado en Unidades Astronómicas (UA) y el tiempo de viaje de la luz en minutos para comunicaciones espaciales.

### 3. Sondas Espaciales NASA + Red de Espacio Profundo (DSN)
- Modelos 3D con plato parabólico de alta ganancia, bus térmico recubierto en Kapton y paneles solares para:
  - **Parker Solar Probe** (órbita elíptica rasante a la corona solar).
  - **James Webb Space Telescope (JWST)** (situado en el punto de Lagrange $L_2$ detrás de la Tierra).
  - **Voyager 1** (trayectoria de escape hacia el espacio interestelar).
- **Enlaces Láser DSN**: Líneas punteadas con paquetes luminosos de telemetría viajando en tiempo real entre la Tierra y cada sonda espacial.

### 4. Fenómenos Astrofísicos, Sandbox N-Body e Inmersión
- **Cometa 1P/Halley**: Con órbita altamente excéntrica y **doble cola dinámica** (cola iónica azul apuntando siempre en dirección antisolar por el viento solar y cola de polvo curva).
- **Tormenta Solar (`⚡ Tormenta Solar`) y Auroras Polares 3D**: Dispara una Eyección de Masa Coronal (CME) desde el Sol que al propagarse sobrecarga las magnetosferas e ilumina los anillos de auroras polares en la **Tierra, Júpiter y Saturno**.
- **Lanzador Gravitacional de Asteroides (`☄ Lanzar Asteroide`)**: Dispara un bólido incandescente cuya trayectoria se integra numéricamente en tiempo real bajo la atracción gravitatoria del Sol y los planetas cercanos.
- **Zona de Habitabilidad Estelar (*Goldilocks Zone*)**: Ajusta la luminosidad solar ($0.40\,L_\odot$ a $2.80\,L_\odot$) y observa cómo el anillo verde de habitabilidad se expande hacia Marte o se contrae hacia Venus.
- **Corte Transversal 3D del Núcleo**: Abre la corteza del planeta en 3D para revelar su manto convectivo y su núcleo interno incandescente.
- **Panel de Encuadre y Rotación 3D (3 Barras Gimbal)**: Desplaza el centro óptico del Sistema Solar hacia la **Izquierda/Derecha** (`X`), **Arriba/Abajo** (`Y`) mediante `camera.setViewOffset` y gira en **360°** la orientación orbital del sistema.
- **Sintetizador de Audio Electromagnético (Web Audio API)**: Paisaje sonoro procedural generado en tiempo real con la firma acústica única de cada planeta.

---

## 🎮 Controles Rápidos

| Control / Acción | Descripción |
| :--- | :--- |
| **Clic izquierdo + arrastrar** | Orbitar la cámara 3D alrededor del objetivo actual |
| **Rueda del ratón (Scroll)** | Zoom desde superficie planetaria hasta el Cinturón de Kuiper |
| **Clic sobre planeta / etiqueta** | Enfocar cámara y abrir telemetría en vivo del cuerpo celeste |
| **Panel `ENCUADRE & ROTACIÓN 3D`** | 3 barras deslizantes (`↔ Izq/Der`, `↕ Arriba/Abajo`, `⟳ Rotación`) + botones `⌖ Centrar` y `☉ Sol` |
| **Botón `✕ Ocultar` / `◀ Mostrar`** | Ocultar o desplegar la tarjeta lateral derecha de telemetría |
| **Modo `WASD + Q/E`** | Activable en la pestaña *Capas 3D* para pilotar libremente por el espacio |

---

## 🗂️ Estructura del Proyecto

```text
solar-system-digital-twin/
├── index.html          # Interfaz aeroespacial HUD, paneles de telemetría y modal <dialog>
├── styles.css          # Diseño glassmórfico, animaciones @starting-style y layout responsivo
├── app.js              # Motor 3D Three.js, solucionador de Kepler, sondas DSN, física N-Body y WebAudio
├── shaders.js          # Shaders GLSL (Sol 4D, atmósfera Rayleigh) y generador PBR de texturas y anillos
├── solarData.js        # Base de datos astrofísica y elementos orbitales J2000.0
├── vendor/
│   └── three.module.js # Núcleo local de Three.js r160
└── netlify.toml        # Configuración de cabeceras y despliegue continuo en Netlify
```

---

## 🚀 Ejecución Local

No requiere compilación ni *bundlers* pesados gracias al uso nativo de **ES Modules (`importmap`)**:

```bash
# Clonar el repositorio
git clone https://github.com/fernandovd10-code/solar-system-digital-twin.git
cd solar-system-digital-twin

# Iniciar un servidor HTTP estático local
python3 -m http.server 8090
```

Luego abre **http://localhost:8090** en tu navegador.

---

## 📄 Licencia

Distribuido bajo la licencia **MIT**. Desarrollado por **Fernando Vázquez Díaz**.
