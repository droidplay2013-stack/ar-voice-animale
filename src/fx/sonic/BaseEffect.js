import * as THREE from "three";

/**
 * BaseEffect
 * ----------
 * القاعدة المشتركة لكل المؤثرات المرئية (Visual Effects).
 *
 * توفر هذه الفئة:
 *  - واجهة تحكم موحّدة: getObject / setScale / setSpeed / setIntensity
 *  - منطق الواقع المعزز: placeInAR / restoreDesktop
 *  - نظام مقياس موحّد: _scale (تحكم المستخدم) * arScale (تكبير الواقع المعزز) * baseScale (حجم المؤثر الأساسي)
 *
 * كيفية بناء مؤثر جديد (راجع README لمثال كامل):
 *  1. class MyEffect extends BaseEffect
 *  الخطوة 2: في المُنشئ استدعِ super() ثم أنشئ المجسّم وأسنده إلى this.rootObject
 *  الخطوة 3: عرّف القيم الافتراضية: arPos / desktopPos / arScale / baseScale
 *  الخطوة 4: أعد كتابة applyScale() لتطبيق المقياس على مجسّمك
 *  الخطوة 5: أعد كتابة update(audio, time) لحركة المؤثر حسب الموسيقى
 */

export class BaseEffect {
  constructor() {
    // معاملات تحكم عامة (يستطيع المؤثر إضافة المزيد)
    this.params = {
      scale: 1,
      speed: 1,
      intensity: 1,
    };

    // مقياس تحكم المستخدم (عبر سلايدر Scale)
    this._scale = 1;

    // عامل تكبير داخل الواقع المعزز (تضبطه كل فئة حسب حجم مجسّمها)
    this.arScale = 1;

    // القيمة الافتراضية لعامل التكبير (تُحفظ عند أول دخول لإعادة ضبطها عند الخروج)
    this._defaultARScale = null;

    // عامل تضخيم حركة الصوت داخل الواقع المعزز:
    // يرفع قيم bass/mid/high/energy/beat عند تمريرها عبر ampAudio()
    // لتعويض ضعف الحركة الملحوظة هناك (يتجاهله AudioMonitor ليبقى
    // مخلصاً لطيف الصوت الحقيقي؛ أعمدة الفايكاليزر تعتمد frequency الخام)
    this.arMotion = 1;

    // الحجم الأساسي للمؤثر (يختلف من مؤثر لآخر)
    this.baseScale = 1;

    // الموضع الافتراضي داخل الواقع المعزز
    this.arPos = new THREE.Vector3(0, 1.2, -1.5);

    // الموضع الافتراضي على سطح المكتب
    this.desktopPos = new THREE.Vector3(0, 0, 0);

    // الكائن الذي يُضاف للمشهد (Group أو Mesh) — يسنده المؤثر في مُنشئه
    this.rootObject = null;

    // ساعة المؤثر: زمن متراكم مضروب بالسرعة (يُحدَّث في advanceTime)
    // استعمال time*speed مباشرةً كان يُحدث قفزة في الحركة عند تحريك
    // سلايدر السرعة (لأن كل الزمن الماضي يُعاد ضربه بالقيمة الجديدة)
    this._t = 0;
    this._lastTime = null;

    // زمن الإطار الحالي بالثواني (يضبطه advanceTime) — تستخدمه المؤثرات
    // التي تزيد الدوران تراكمياً حتى لا تتبع سرعتها معدل الإطارات
    this._dt = 0;

    // كائن الصوت المضخّم داخل الواقع المعزز (يُعاد استخدامه كل إطار)
    this._ampAudio = null;
  }

  /**
   * تقديم ساعة المؤثر بمقدار زمن هذا الإطار مضروباً بالسرعة الحالية.
   * تُستدعى مرة واحدة في بداية update() ويُستخدم الناتج بدل time*speed.
   */
  advanceTime(time) {
    const last = this._lastTime;
    this._lastTime = time;

    if (last === null) {
      this._dt = 0;
      return this._t;
    }

    // قصّ الفارق: يمنع قفزة ضخمة بعد توقف الحلقة (تبديل تبويب/جلسة AR)
    let dt = time - last;
    if (dt < 0) dt = 0;
    else if (dt > 0.1) dt = 0.1;

    this._dt = dt;
    this._t += dt * (this.params ? this.params.speed : 1);

    return this._t;
  }

  /** إرجاع الكائن الذي يضيفه EffectManager للمشهد */
  getObject() {
    return this.rootObject;
  }

  /** تعيين مقياس المستخدم + تطبيق فوري (يُستدعى من سلايدر Scale) */
  setScale(v) {
    this._scale = v;
    if (this.params) this.params.scale = v;
    this.applyScale();
  }

  /** تعيين سرعة المؤثر (تستقبلها update داخل المؤثر) */
  setSpeed(v) {
    if (this.params) this.params.speed = v;
  }

  /** تعيين شدة المؤثر */
  setIntensity(v) {
    if (this.params) this.params.intensity = v;
  }

  /**
   * نقل المؤثر إلى موضع داخل الواقع المعزز.
   * القيم: { x, y, z } واختيارياً { arScale }
   */
  placeInAR(opts = {}) {
    const root = this.getObject();
    if (!root) return;

    // حفظ عامل التكبير الافتراضي لأول مرة حتى نعيده كما كان عند الخروج
    if (this._defaultARScale === null) this._defaultARScale = this.arScale;

    this.inAR = true;

    const x = opts.x !== undefined ? opts.x : this.arPos.x;
    const y = opts.y !== undefined ? opts.y : this.arPos.y;
    const z = opts.z !== undefined ? opts.z : this.arPos.z;

    this.arScale = opts.arScale !== undefined ? opts.arScale : this.arScale;
    root.position.set(x, y, z);
    this.applyScale();
  }

  /** إعادة المؤثر إلى موضعه على سطح المكتب بعد خروج الواقع المعزز */
  restoreDesktop() {
    const root = this.getObject();
    if (!root) return;

    this.inAR = false;

    // إعادة عامل التكبير إلى قيمته قبل دخول الواقع المعزز حتى يبقى الحجم كما كان
    this.arScale =
      this._defaultARScale !== null ? this._defaultARScale : 1;
    root.position.copy(this.desktopPos);
    this.applyScale();
  }

  /**
   * تضخيم قيم الصوت (bass/mid/high/energy/beat) داخل الواقع المعزز
   * لتعويض ضعف الحركة الملحوظة هناك. تُستدعى في أول update لكل مؤثر.
   * تُترك frequency كما هي حتى تبقى أعمدة الطيف حقيقية بلا تشبّع.
   */
  ampAudio(audio) {
    if (!audio || !this.inAR || this.arMotion <= 1) return audio;

    const m = this.arMotion;

    // كائن واحد يُعاد ملؤه كل إطار بدل إنشاء كائن جديد (ضغط على الذاكرة)
    const out = this._ampAudio || (this._ampAudio = {});

    out.bass = Math.min(1, audio.bass * m);
    out.mid = Math.min(1, audio.mid * m);
    out.high = Math.min(1, audio.high * m);
    out.energy = Math.min(1, audio.energy * m);
    out.bassPeak = Math.min(1, audio.bassPeak * m);
    out.beat = Math.min(1, audio.beat * m);
    out.bassRaw = Math.min(1, (audio.bassRaw || 0) * m);
    out.frequency = audio.frequency;
    out.peakHz = audio.peakHz;
    out.title = audio.title;

    return out;
  }

  /**
   * تطبيق المقياس الكامل على المجسّم.
   * الصيغة الموحدة: _scale * arScale * baseScale
   * تعيد كتابة هذه الدالة في كل مؤثر بحسب مجسّمه (group أو mesh).
   */
  applyScale() {}
}
