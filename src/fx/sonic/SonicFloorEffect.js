import * as THREE from "three";

import { BaseEffect } from "./BaseEffect.js";

// ================================================================
// مؤثر Sonic Floor — ساحة ضوء تدخل إليها وتقف داخلها
// ----------------------------------------------------------------
// مصمَّم للواقع المعزز تحديداً، وهدفه الأول أن **يبدو موجوداً في الغرفة**
// لا مرسوماً فوق صورة الكاميرا.
//
// ‼️ القاعدة الحاكمة: الأرضية مسطّحة تماماً — بلا أي ارتفاع.
//    الضوء الحقيقي الساقط على أرض ليس له سماكة ولا يتموّج ولا يتنفّس.
//    أي إزاحة رأسية في سطح البركة تجعل الدماغ يقرأها فوراً كصفيحة
//    مطاطية مرسومة فوق الأرض لا كضوء واقع عليها — وهذا بالضبط ما كان
//    يجعل الشكل مزيّفاً. كل الحركة هنا تحدث في **السطوع واللون والنمط**،
//    ولا شيء منها في الهندسة.
//
//    التجسيم لم يُلغَ، بل انتقل إلى مكانه الصحيح: الفضاء الذي تقف فيه.
//    أعمدة الضوء تعلوك، والشرر يصعد حولك، وأنت تمشي بينها فترى اختلاف
//    المنظر الحقيقي. هذا تجسيم تصدّقه العين، بعكس أرضية منتفخة.
//
// بقية القواعد:
//
//  1. ميزانية ضوئية مضبوطة: كل الطبقات تمر عبر منحنى تعريض ناعم
//     ‎(1 - exp(-c))‎ فلا يصل أي بكسل إلى الأبيض المقصوص. التوهج
//     المزيّف مصدره تراكم طبقات إضافية كلٌّ منها بقيمة 1.0 حتى تُقصّ
//     كلها إلى أبيض؛ المنحنى يمنع ذلك ويُبقي اللون في الأجزاء الساطعة.
//
//  2. لون متماسك بدل قوس قزح: الضوء الحقيقي له درجة لون واحدة. الصبغة
//     تنساب ببطء وتتغيّر ضمن نطاق ضيق جداً حول الساحة.
//
//  3. تفاعل مع الأرضية لا فوقها فقط: تمريرة أرضية واحدة تفعل شيئين
//     معاً بمزج مضروب مسبقاً (premultiplied): تُظلم صورة الكاميرا حول
//     الساحة قليلاً (تباين موضعي = تثبيت على السطح) وتُضيف انسكاب ضوء
//     خافتاً على الأرضية المجاورة. قناة ألفا في WebXR هي ما يحجب صورة
//     الكاميرا و RGB هي ما يُضاف إليها: كاميرا×(1-ظل) + ضوء.
//
//  4. تكيّف مع إضاءة الغرفة الحقيقية عبر ‎setEnvLight()‎.
//
//  5. حبيبات بحجم بكسل الشاشة تُقارب ضجيج مستشعر الكاميرا.
//
//  6. مركز هادئ: أنت تقف فيه. لا قلب متوهج يلمع في وجهك من عند قدميك،
//     والأحداث كلها تقع حولك لا تحتك.
//
// ملاحظة تصميمية: حجم الساحة **لا** ينبض مع الموسيقى. حدودها ثابتة في
// المكان تماماً كضوء مسلّط من مسقط ضوئي مثبّت في السقف.
//
// نظام الإحداثيات: كل الأجزاء تُدار ‎-90°‎ حول X، فالمستوى المحلي XY
// هو الأرض و ‎+Z‎ المحلي هو الأعلى. الشادرات كلها تتبع هذا العرف.
//
// يرث من BaseEffect (واجهة موحدة + دعم الواقع المعزز).
// ================================================================

// عدد نطاقات الطيف الزاوية (أعمدة الإكولايزر الدائري)
const BANDS = 64;

// أقصى عدد موجات إيقاع نشطة في وقت واحد
const RINGS = 6;

// عدد أعمدة الضوء حول الساحة (تمشي بينها)
const BEAMS = 44;

// عدد جسيمات الشرر المتصاعد حولك
const SPARKS = 150;

// أعلى خانة تردد مفيدة موسيقياً (ما فوقها ضجيج غالباً)
const SPEC_TOP_BIN = 400;

// نصف قطر التمريرة الأرضية (أوسع من الساحة ليتسع للظل والانسكاب)
const GROUND_R = 1.5;

// ================================================================
// دوال GLSL مشتركة بين كل شادرات المؤثر (قمم وبكسل).
// لا توجد هنا دالة ارتفاع — الأرضية مسطّحة عمداً (راجع أعلى الملف).
// ================================================================

const SHARED_GLSL = /* glsl */ `

  #define RINGS ${RINGS}
  #define BANDS ${BANDS}.0

  const float TAU = 6.2831853;

  uniform sampler2D uSpec;
  uniform vec2 uRings[RINGS];
  uniform float uTime;
  uniform float uHue;
  uniform float uBass;
  uniform float uEnergy;
  uniform float uHigh;
  uniform float uBeat;
  uniform float uExposure;
  uniform float uEnvShadow;
  uniform float uSeed;
  uniform vec3 uEnvTint;

  vec3 hsv2rgb(vec3 c){
    vec3 p = abs(fract(c.xxx + vec3(0.0, 2.0/3.0, 1.0/3.0)) * 6.0 - 3.0);
    return c.z * mix(vec3(1.0), clamp(p - 1.0, 0.0, 1.0), c.y);
  }

  // مستوى النطاق الترددي عند زاوية معيّنة (u في [0,1] حول الساحة)
  float bandLevel(float u){
    return texture2D(uSpec, vec2(u, 0.5)).r;
  }

  // الصبغة: تنساب ببطء، وتتغيّر ضمن **نطاق ضيق** حول الساحة.
  // مصدر ضوء واحد له درجة لون واحدة؛ توزيع عجلة الألوان كاملة على
  // الأرض هو ما يجعل المؤثر يُقرأ كرسم حاسوبي لا كضوء في الغرفة.
  float hueAt(float u, float r, float s){
    return fract(uHue + u * 0.10 - r * 0.05 + s * 0.06);
  }

`;

// ================================================================
// دوال خاصة بشادرات البكسل فقط (تستعمل gl_FragCoord، فلا يصح إدراجها
// في شادر القمم). هنا يقع كل ما يجعل الضوء يبدو مصوَّراً لا مرسوماً.
// ================================================================

const FRAG_GLSL = /* glsl */ `

  // منحنى تعريض ناعم: يقترب من 1 ولا يبلغه أبداً.
  // نتخطّى تونمابينغ الرندر (toneMapped:false) لأن الخلفية هنا صورة
  // كاميرا لا مشهد ثلاثي الأبعاد، فنطبّق منحنانا الخاص بدلاً منه —
  // من دونه تتراكم الطبقات الإضافية وتُقصّ كلها إلى أبيض ميّت.
  vec3 softExpose(vec3 c){
    return 1.0 - exp(-max(c, vec3(0.0)));
  }

  // حبيبات بحجم بكسل واحد تتجدد كل إطار: تُقارب ضجيج مستشعر الكاميرا
  float grain(){
    float n = fract(
      sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233)) + uSeed) * 43758.5453
    );
    return 0.94 + n * 0.12;
  }

  // المعالجة النهائية لكل طبقة ضوء: موازنة بيضاء مع إضاءة الغرفة،
  // ثم التعريض (شدة المستخدم × تكيّف الإضاءة)، ثم الحبيبات
  vec3 grade(vec3 col){
    col *= mix(vec3(1.0), uEnvTint, 0.45);
    return softExpose(col * uExposure) * grain();
  }

`;

export class SonicFloorEffect extends BaseEffect {

  constructor() {
    super();

    this.params = {
      scale: 1,
      speed: 1,
      intensity: 1,
    };

    // يخبر ARManager أن هذا المؤثر يُوضع على مستوى الأرض (y=0) لا
    // على ارتفاع النظر عند الإضافة بلا نقرة على سطح حقيقي
    this.groundAligned = true;

    // القيم الافتراضية للواقع المعزز.
    // baseScale أكبر من السابق: الساحة يجب أن تتّسع لك ولخطواتك داخلها،
    // لا أن تقف خارجها وتنظر إليها.
    this.arScale = 1.2;
    this.arMotion = 1.4;
    this.baseScale = 2.4;

    // في الواقع المعزز: مركزها قريب منك حتى تكون واقفاً داخلها فعلاً
    this.arPos.set(0, 0, -1.1);

    // على سطح المكتب: منخفضة قليلاً حتى تُرى بمنظور مائل
    this.desktopPos.set(0, -0.9, 0);

    this.group = new THREE.Group();
    this.rootObject = this.group;

    // حالة موجات الإيقاع: نصف القطر + ما تبقى من عمرها
    this._rings = [];
    this._ringUniform = [];

    for (let i = 0; i < RINGS; i++) {
      this._rings.push({ r: 0, life: 0 });
      this._ringUniform.push(new THREE.Vector2(0, 0));
    }

    this._prevBeat = 0;
    this._ringCooldown = 0;

    // أساس الصبغة المنسابة (يتقدّم كل إطار — لا يقفز مع الضربات)
    this._hue = Math.random();

    // زر GLOW في شريط الواقع المعزز: زيادة تعريض محدودة لا مضاعفة
    this._glow = 0;

    // تكيّف إضاءة الغرفة (1 = محايد: سطح المكتب أو جهاز بلا تقدير إضاءة)
    this._envExposure = 1;
    this._envShadow = 1;

    this.createSpectrum();
    this.createUniforms();
    this.createGround();
    this.createFloor();
    this.createBeams();
    this.createSparks();
  }

  // ==========================
  // نسيج الطيف: نطاق لكل زاوية حول الساحة
  // 64 بايت تُرفع كل إطار — أرخص بكثير من متغيّر uniform لكل نطاق
  // ==========================

  createSpectrum() {
    this.specData = new Uint8Array(BANDS);

    this.specTexture = new THREE.DataTexture(
      this.specData,
      BANDS,
      1,
      THREE.RedFormat
    );

    this.specTexture.magFilter = THREE.LinearFilter;
    this.specTexture.minFilter = THREE.LinearFilter;
    this.specTexture.wrapS = THREE.RepeatWrapping;
    this.specTexture.needsUpdate = true;

    // قيم النطاقات المنعّمة (هجوم سريع، هبوط ناعم)
    this._bands = new Float32Array(BANDS);

    // حدود الخانات لكل نطاق: توزيع أسّي يمنح الترددات المنخفضة
    // تفصيلاً أكبر (تجميعها خطياً يجعل نصف الدائرة ميتاً)
    this._bandEdges = new Uint16Array(BANDS + 1);

    for (let i = 0; i <= BANDS; i++) {
      const k = Math.pow(i / BANDS, 1.7);
      this._bandEdges[i] = Math.min(SPEC_TOP_BIN, Math.round(k * SPEC_TOP_BIN));
    }
  }

  /** كائن uniforms واحد تتشاركه كل أجزاء المؤثر (تحديث واحد لكل إطار) */
  createUniforms() {
    this.uniforms = {
      uSpec: { value: this.specTexture },
      uRings: { value: this._ringUniform },
      uTime: { value: 0 },
      uHue: { value: this._hue },
      uBass: { value: 0 },
      uEnergy: { value: 0 },
      uHigh: { value: 0 },
      uBeat: { value: 0 },

      // التعريض النهائي: شدة المستخدم × زر GLOW × تكيّف إضاءة الغرفة
      uExposure: { value: 1 },

      // قوة تعتيم الأرضية (تضعف في الغرف المظلمة: لا شيء لنُظلمه)
      uEnvShadow: { value: 1 },

      // لون إضاءة الغرفة المقدَّر (أبيض = محايد)
      uEnvTint: { value: new THREE.Vector3(1, 1, 1) },

      // بذرة الحبيبات (تتغيّر كل إطار)
      uSeed: { value: 0 },
    };
  }

  // ==========================
  // التمريرة الأرضية: علاقة المؤثر بالسطح الحقيقي تحته
  // ----------------------------------------------------------------
  // مزج مضروب مسبقاً (premultiplied): قناة ألفا تحجب صورة الكاميرا
  // وقناة RGB تُضاف إليها، فتؤدي تمريرة واحدة الدورين معاً:
  //   النتيجة = كاميرا × (1 - ظل) + انسكاب ضوء
  // ==========================

  createGround() {
    const material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,

      vertexShader: `

        varying vec2 vUv;

        void main(){
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }

      `,

      fragmentShader: `

        ${SHARED_GLSL}
        ${FRAG_GLSL}

        varying vec2 vUv;

        void main(){

          // نصف القطر بوحدات الساحة نفسها (الأرضية تنتهي عند r = 1)
          float r = length((vUv - 0.5) * 2.0) * ${GROUND_R.toFixed(3)};

          // تعتيم داخلي خفيف تحت الساحة + حلقة تلامس عند حافتها
          float inner = (1.0 - smoothstep(0.0, 1.05, r)) * 0.08;

          float dEdge = (r - 0.95) / 0.30;
          float halo = exp(-dEdge * dEdge) * 0.13;

          float shadow =
            (inner + halo) * (0.72 + uEnergy * 0.45) * uEnvShadow;

          // انسكاب الضوء على الأرضية المجاورة
          float dS = (r - 0.85) / 0.55;

          float spill =
            exp(-dS * dS) * (0.040 + uBass * 0.065 + uEnergy * 0.035);

          vec3 col = hsv2rgb(vec3(hueAt(0.0, 0.9, 0.0), 0.45, 1.0)) * spill;

          gl_FragColor = vec4(grade(col), clamp(shadow, 0.0, 1.0));

        }

      `,

      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,

      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.OneFactor,
      blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
      blendEquationAlpha: THREE.AddEquation,
    });

    this.ground = new THREE.Mesh(
      new THREE.CircleGeometry(GROUND_R, 64),
      material
    );

    this.ground.rotation.x = -Math.PI / 2;
    this.ground.position.y = 0.001;
    this.ground.renderOrder = 1;

    this.group.add(this.ground);
  }

  // ==========================
  // الأرضية: نمط الضوء نفسه — **مسطّح تماماً**
  // ----------------------------------------------------------------
  // لوح واحد من مثلثين فقط. كل الشكل يُحسب في شادر البكسل من الموضع
  // المحلي، فلا حاجة لتقسيم كثيف ولا تُشوَّه الدوائر مهما خشُنت الشبكة
  // (حساب نصف القطر لكل بكسل أدقّ من استيفائه بين القمم). هذا أرخص
  // بكثير من الشبكة السابقة ذات آلاف المثلثات، وأصحّ شكلاً.
  // ==========================

  createFloor() {
    const material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,

      vertexShader: `

        varying vec2 vPos;

        void main(){
          // المستوى المحلي XY هو الأرض؛ نمرّر الموضع كما هو بلا أي إزاحة
          vPos = position.xy;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }

      `,

      fragmentShader: `

        ${SHARED_GLSL}
        ${FRAG_GLSL}

        varying vec2 vPos;

        void main(){

          float r = length(vPos);

          // خارج القرص: لا شيء (زوايا اللوح)
          if(r > 1.0) discard;

          float u = fract(atan(vPos.y, vPos.x) / TAU + 0.5);

          float s = bandLevel(u);

          // ---------- أعمدة الإكولايزر الدائرية ----------
          // تبدأ بعيداً عن المركز: أنت واقف هناك
          float inner = 0.30;
          float outer = inner + 0.05 + s * 0.40;

          float bar =
              smoothstep(inner - 0.015, inner + 0.015, r)
            * (1.0 - smoothstep(outer - 0.02, outer + 0.03, r));

          float sect = fract(u * BANDS);
          bar *= smoothstep(0.0, 0.16, sect) * (1.0 - smoothstep(0.84, 1.0, sect));

          // ---------- موجات الإيقاع ----------
          // حلقات سطوع تمرّ على الأرض وتحت قدميك — لا نتوءات
          float ripple = 0.0;

          for(int i = 0; i < RINGS; i++){
            float rr = uRings[i].x;
            float life = uRings[i].y;
            if(life <= 0.0) continue;

            float d = abs(r - rr);
            ripple += (1.0 - smoothstep(0.0, 0.05, d)) * life;
          }

          // ---------- شبكة الأرضية ----------
          // إشارة المنظور الحقيقية: وأنت تمشي داخلها تتحرك الحلقات
          // تحت قدميك بالشكل الذي يتوقّعه دماغك من نقشٍ على أرض ثابتة
          float dR = 0.5 - abs(fract(r * 6.0) - 0.5);
          float gridR = 1.0 - smoothstep(0.0, 0.10, dR);

          float dA = 0.5 - abs(fract(u * 24.0) - 0.5);
          float gridA = (1.0 - smoothstep(0.0, 0.06, dA)) * smoothstep(0.15, 0.55, r);

          float sweep = 0.82 + 0.18 * sin(uTime * 1.6 - r * 6.0);
          float grid = max(gridR, gridA) * (0.30 + uEnergy * 0.35) * sweep;

          // ---------- غسل مركزي هادئ ----------
          // ليس قلباً متوهجاً: أنت تقف هنا. ضوء خافت واسع فقط، يتنفّس
          // مع الباس دون أن يلمع في وجهك من عند قدميك
          float wash = (1.0 - smoothstep(0.0, 0.55, r)) * (0.035 + uBass * 0.10);

          // ---------- الألوان ----------
          float hue = hueAt(u, r, s);

          vec3 barCol = hsv2rgb(vec3(hue, 0.72 - s * 0.22, 1.0));
          vec3 ripCol = hsv2rgb(vec3(fract(hue + 0.10), 0.55, 1.0));
          vec3 gridCol = hsv2rgb(vec3(fract(hue + 0.04), 0.50, 1.0));
          vec3 washCol = hsv2rgb(vec3(fract(hue + 0.03), 0.30, 1.0));

          vec3 col = barCol * bar * (0.42 + uHigh * 0.35 + uEnergy * 0.25);

          col += ripCol * ripple * 0.50;
          col += gridCol * grid * 0.05;
          col += washCol * wash;

          // ومضة خفيفة مع الضربة: سطوع فقط، بلا أي تغيّر في الشكل
          col *= 1.0 + uBeat * 0.06;

          // تلاشٍ عند الحافة: بلا حدّ حاد يكشف أنه قرص مرسوم
          col *= 1.0 - smoothstep(0.86, 1.0, r);

          // ضوء صرف بـ alpha صفري: يُضاف فوق صورة الكاميرا ولا يحجبها
          // (الحجب كله يقع في التمريرة الأرضية أعلاه)
          gl_FragColor = vec4(grade(col), 0.0);

        }

      `,

      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,

      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
      blendSrcAlpha: THREE.OneFactor,
      blendDstAlpha: THREE.OneFactor,
      blendEquationAlpha: THREE.AddEquation,
    });

    // مثلثان اثنان فقط — الشكل كله في شادر البكسل
    this.floor = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2, 1, 1),
      material
    );

    this.floor.rotation.x = -Math.PI / 2;
    this.floor.position.y = 0.004;
    this.floor.renderOrder = 2;

    this.group.add(this.floor);
  }

  // ==========================
  // أعمدة الضوء: هنا يقع التجسيم الحقيقي
  // ----------------------------------------------------------------
  // ترتفع فوق قامتك وتقف عند حافة الساحة، فتمشي بينها ويتغيّر منظرها
  // مع كل خطوة — وهذا اختلاف منظر حقيقي لا يمكن لأي رسم مسطّح تزييفه.
  // لكل عمود لوحان متقاطعان (فيبدو أسطوانة من أي زاوية) ومقطع عرضي
  // ناعم عبر aSide — المستطيل ذو الحافة القاطعة أول ما يفضح التركيب.
  // ==========================

  createBeams() {
    const RADIUS = 0.86;
    const HALF_W = 0.030;

    // لوحان × مثلثان × 3 قمم
    const verts = BEAMS * 12;

    const position = new Float32Array(verts * 3);
    const aUp = new Float32Array(verts);
    const aBand = new Float32Array(verts);
    const aSide = new Float32Array(verts);

    let v = 0;

    const push = (x, y, up, band, side) => {
      position[v * 3] = x;
      position[v * 3 + 1] = y;
      position[v * 3 + 2] = 0;
      aUp[v] = up;
      aBand[v] = band;
      aSide[v] = side;
      v++;
    };

    // لوح واحد من نقطتي قاعدة (a عند الحافة ‎-1‎ و b عند ‎+1‎)
    const quad = (ax, ay, bx, by, band) => {
      push(ax, ay, 0, band, -1);
      push(bx, by, 0, band, 1);
      push(bx, by, 1, band, 1);
      push(ax, ay, 0, band, -1);
      push(bx, by, 1, band, 1);
      push(ax, ay, 1, band, -1);
    };

    for (let i = 0; i < BEAMS; i++) {
      const ang = (i / BEAMS) * Math.PI * 2;

      const cx = Math.cos(ang) * RADIUS;
      const cy = Math.sin(ang) * RADIUS;

      // نفس عرف الزاوية المستخدم في شادر الأرضية
      const band = (((ang / (Math.PI * 2) + 0.5) % 1) + 1) % 1;

      // اتجاه مماسّي واتجاه شعاعي: لوحان متعامدان
      const tx = -Math.sin(ang) * HALF_W;
      const ty = Math.cos(ang) * HALF_W;

      const dx = Math.cos(ang) * HALF_W;
      const dy = Math.sin(ang) * HALF_W;

      quad(cx - tx, cy - ty, cx + tx, cy + ty, band);
      quad(cx - dx, cy - dy, cx + dx, cy + dy, band);
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(position, 3));
    geometry.setAttribute("aUp", new THREE.BufferAttribute(aUp, 1));
    geometry.setAttribute("aBand", new THREE.BufferAttribute(aBand, 1));
    geometry.setAttribute("aSide", new THREE.BufferAttribute(aSide, 1));

    const material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,

      vertexShader: `

        ${SHARED_GLSL}

        attribute float aUp;
        attribute float aBand;
        attribute float aSide;

        varying float vUp;
        varying float vLevel;
        varying float vBand;
        varying float vSide;

        void main(){

          float s = bandLevel(aBand);

          // القاعدة على الأرض تماماً (z = 0): الأرضية مسطّحة
          // ارتفاع سخيّ: يجب أن تعلوك حتى تشعر أنك دخلت بينها
          float h = (0.06 + s * 0.78) * (1.0 + uBeat * 0.12);

          vec3 pos = position;
          pos.z = aUp * h;

          vUp = aUp;
          vLevel = s;
          vBand = aBand;
          vSide = aSide;

          gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);

        }

      `,

      fragmentShader: `

        ${SHARED_GLSL}
        ${FRAG_GLSL}

        varying float vUp;
        varying float vLevel;
        varying float vBand;
        varying float vSide;

        void main(){

          // نفس صبغة الأرضية التي تحته
          float hue = hueAt(vBand, 0.86, vLevel);

          vec3 col = hsv2rgb(vec3(hue, 0.68 - vLevel * 0.20, 1.0));

          // مقطع عرضي ناعم بدل حافة قاطعة
          float profile = exp(-vSide * vSide * 2.2);

          // ألمع عند نقطة التلامس بالأرض ثم يتلاشى صعوداً كضباب مضاء
          float fade = pow(1.0 - vUp, 1.9);
          float foot = exp(-vUp * 12.0) * 0.35;

          // 0.5 تعويضاً عن اللوحين المتقاطعين (يتراكمان في المنتصف)
          col *= (fade + foot) * profile * 0.5;
          col *= 0.22 + vLevel * 0.75 + uEnergy * 0.20;

          gl_FragColor = vec4(grade(col), 0.0);

        }

      `,

      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,

      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
      blendSrcAlpha: THREE.OneFactor,
      blendDstAlpha: THREE.OneFactor,
      blendEquationAlpha: THREE.AddEquation,
    });

    this.beams = new THREE.Mesh(geometry, material);

    this.beams.rotation.x = -Math.PI / 2;
    this.beams.position.y = 0.004;
    this.beams.frustumCulled = false;
    this.beams.renderOrder = 3;

    this.group.add(this.beams);
  }

  // ==========================
  // الشرر المتصاعد: جمرات تصعد حولك وأنت واقف بينها
  // موزّعة على كامل نصف القطر لا عند الحافة، فتحيط بك من كل جهة.
  // كل الحركة داخل الشادر (دورة حياة متكررة) فلا عمل جافاسكربت
  // لكل جسيم في كل إطار.
  // ==========================

  createSparks() {
    const position = new Float32Array(SPARKS * 3);
    const aSeed = new Float32Array(SPARKS);
    const aBand = new Float32Array(SPARKS);
    const aSize = new Float32Array(SPARKS);

    for (let i = 0; i < SPARKS; i++) {
      const ang = Math.random() * Math.PI * 2;

      // توزيع بجذر تربيعي: كثافة متساوية على المساحة بدل تكدّس بالمركز
      const rad = 0.15 + Math.sqrt(Math.random()) * 0.78;

      position[i * 3] = Math.cos(ang) * rad;
      position[i * 3 + 1] = Math.sin(ang) * rad;
      position[i * 3 + 2] = 0;

      aSeed[i] = Math.random();
      aBand[i] = (((ang / (Math.PI * 2) + 0.5) % 1) + 1) % 1;
      aSize[i] = 0.5 + Math.random() * 0.9;
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(position, 3));
    geometry.setAttribute("aSeed", new THREE.BufferAttribute(aSeed, 1));
    geometry.setAttribute("aBand", new THREE.BufferAttribute(aBand, 1));
    geometry.setAttribute("aSize", new THREE.BufferAttribute(aSize, 1));

    const material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,

      vertexShader: `

        ${SHARED_GLSL}

        attribute float aSeed;
        attribute float aBand;
        attribute float aSize;

        varying float vAlpha;
        varying float vHue;

        void main(){

          float s = bandLevel(aBand);

          // دورة حياة متكررة: تولد عند الأرض وتتلاشى وهي تصعد
          float life = fract(uTime * (0.14 + aSeed * 0.18) + aSeed);

          // ترتفع فوق مستوى النظر فتراها تمرّ بجانبك وأنت واقف
          float rise = life * (0.30 + s * 0.65 + uEnergy * 0.25);

          vec3 pos = position;

          // انجراف خارجي خفيف أثناء الصعود (لا تصعد كخيوط مستقيمة)
          pos.xy *= 1.0 + life * 0.10;
          pos.z = rise;

          vec4 mv = modelViewMatrix * vec4(pos, 1.0);

          // ظهور سريع ثم تلاشٍ طويل
          vAlpha =
              smoothstep(0.0, 0.10, life)
            * (1.0 - smoothstep(0.30, 1.0, life))
            * (0.10 + s * 0.60);

          vHue = hueAt(aBand, 0.5, s);

          // سقف صارم على الحجم: المرور بجانب جمرة داخل الساحة يجعلها
          // تلتهم الشاشة بمزج إضافي لولا هذا القيد
          gl_PointSize = min(
            16.0,
            aSize * (18.0 / max(0.35, -mv.z)) * (0.6 + s * 0.7)
          );

          gl_Position = projectionMatrix * mv;

        }

      `,

      fragmentShader: `

        ${SHARED_GLSL}
        ${FRAG_GLSL}

        varying float vAlpha;
        varying float vHue;

        void main(){

          float d = length(gl_PointCoord - 0.5);

          // نواة صغيرة + هالة خافتة جداً
          float core = 1.0 - smoothstep(0.0, 0.22, d);
          float halo = 1.0 - smoothstep(0.0, 0.5, d);

          float glow = core * 0.55 + halo * 0.14;

          vec3 col = hsv2rgb(vec3(vHue, 0.40, 1.0)) * glow * vAlpha;

          gl_FragColor = vec4(grade(col), 0.0);

        }

      `,

      transparent: true,
      depthWrite: false,
      toneMapped: false,

      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
      blendSrcAlpha: THREE.OneFactor,
      blendDstAlpha: THREE.OneFactor,
      blendEquationAlpha: THREE.AddEquation,
    });

    this.sparks = new THREE.Points(geometry, material);

    this.sparks.rotation.x = -Math.PI / 2;
    this.sparks.position.y = 0.004;
    this.sparks.frustumCulled = false;
    this.sparks.renderOrder = 4;

    this.group.add(this.sparks);
  }

  // ==========================
  // التحديث
  // ==========================

  update(time, audio) {
    audio = this.ampAudio(audio);

    const t = this.advanceTime(time);
    const dt = this._dt;

    const bass = audio?.bass || 0;
    const beat = audio?.beat || 0;
    const energy = audio?.energy || 0;

    this._updateSpectrum(audio?.frequency, dt);
    this._updateRings(beat, dt);

    // انسياب الصبغة: بطيء وتراكمي ضمن نطاق ضيّق (انظر hueAt)
    this._hue = (this._hue + dt * (0.012 + energy * 0.06)) % 1;

    const u = this.uniforms;
    u.uTime.value = t;
    u.uHue.value = this._hue;
    u.uBass.value = bass;
    u.uEnergy.value = energy;
    u.uHigh.value = audio?.high || 0;
    u.uBeat.value = beat;

    // التعريض النهائي: شدة المستخدم × زر GLOW × تكيّف إضاءة الغرفة
    u.uExposure.value =
      this.params.intensity * (1 + this._glow * 0.4) * this._envExposure;

    u.uEnvShadow.value = this._envShadow;

    // بذرة الحبيبات: تتجدد كل إطار فيتحرك الضجيج كضجيج مستشعر حقيقي
    u.uSeed.value = Math.random() * 100;

    // دوران بطيء للنمط — كضوء مسلّط من مسقط ضوئي دوّار. مقبول تماماً
    // على أرض مسطّحة، بعكس تدوير جسم مجسّم ملتصق بالأرض
    this.group.rotation.y = t * 0.025;

    // لا نبض في الحجم عمداً: حدود الساحة ثابتة في المكان
  }

  /** تجميع الطيف في نطاقات زاوية منعّمة ورفعها إلى النسيج */
  _updateSpectrum(frequency, dt) {
    if (!frequency || !frequency.length) return;

    // هجوم سريع وهبوط ناعم: الأعمدة تقفز مع الصوت وتنزل بهدوء
    const kUp = 1 - Math.exp(-30 * dt);
    const kDown = 1 - Math.exp(-7 * dt);

    const edges = this._bandEdges;
    const bands = this._bands;
    const data = this.specData;
    const max = frequency.length - 1;

    for (let i = 0; i < BANDS; i++) {
      let from = edges[i];
      let to = edges[i + 1];

      if (to <= from) to = from + 1;
      if (from > max) from = max;
      if (to > max + 1) to = max + 1;

      // ذروة النطاق (أوضح بصرياً من متوسطه)
      let peak = 0;

      for (let j = from; j < to; j++) {
        const v = frequency[j];
        if (v > peak) peak = v;
      }

      // كسب خفيف للترددات العالية: طاقتها أقل طبيعياً فتبدو ميتة
      const boost = 1 + (i / BANDS) * 1.35;
      const target = Math.min(1, (peak / 255) * boost);

      const cur = bands[i];
      bands[i] = cur + (target - cur) * (target >= cur ? kUp : kDown);

      data[i] = bands[i] * 255;
    }

    this.specTexture.needsUpdate = true;
  }

  /** إطلاق موجة مع كل ضربة وتقدّم الموجات النشطة */
  _updateRings(beat, dt) {
    // حافة صاعدة للإيقاع + فترة سماح حتى لا تُغرق الضربات المتلاحقة الشاشة
    this._ringCooldown -= dt;

    if (beat > 0.6 && this._prevBeat <= 0.6 && this._ringCooldown <= 0) {
      const slot = this._freeRing();

      if (slot) {
        slot.r = 0.05;
        slot.life = 1;
        this._ringCooldown = 0.11;
      }
    }

    this._prevBeat = beat;

    const speed = 0.85 * (this.params.speed || 1);

    for (let i = 0; i < RINGS; i++) {
      const ring = this._rings[i];
      const out = this._ringUniform[i];

      if (ring.life <= 0) {
        out.set(0, 0);
        continue;
      }

      ring.r += speed * dt;

      // تتلاشى وهي تبتعد عن المركز
      ring.life = 1 - ring.r;

      if (ring.r >= 1 || ring.life <= 0) {
        ring.life = 0;
        out.set(0, 0);
        continue;
      }

      out.set(ring.r, ring.life * ring.life);
    }
  }

  /** أقدم خانة موجة متاحة (أو الأضعف عند امتلاء الكل) */
  _freeRing() {
    let weakest = null;

    for (let i = 0; i < RINGS; i++) {
      const ring = this._rings[i];

      if (ring.life <= 0) return ring;

      if (!weakest || ring.life < weakest.life) weakest = ring;
    }

    return weakest;
  }

  // ==========================
  // الواجهة الموروثة من BaseEffect
  // ==========================

  applyScale() {
    this.group.scale.setScalar(
      this._scale * this.arScale * this.baseScale
    );
  }

  // زر GLOW في الواقع المعزز: زيادة تعريض محدودة (‎+40%‎) لا مضاعفة.
  // المضاعفة تدفع كل شيء إلى قمة منحنى التعريض فيصير المؤثر بقعة بيضاء
  setGlow(on) {
    this._glow = on ? 1 : 0;
  }

  /**
   * تقدير إضاءة الغرفة من WebXR (يستدعيه ARManager كل ~ربع ثانية).
   *
   * @param {number} intensity شدة نسبية مُعايَرة: 1 ≈ غرفة عادية
   * @param {number} r ميل اللون الأحمر لإضاءة الغرفة (1 = محايد)
   * @param {number} g ميل اللون الأخضر
   * @param {number} b ميل اللون الأزرق
   */
  setEnvLight(intensity, r = 1, g = 1, b = 1) {
    const e = Math.max(0, Math.min(1.6, intensity ?? 1));

    // e = 1 (محايد) ← تعريض 1.0 تماماً كوضع سطح المكتب
    this._envExposure = 0.55 + 0.45 * e;
    this._envShadow = 0.45 + 0.55 * Math.min(1, e);

    this.uniforms.uEnvTint.value.set(r, g, b);
  }

}
