(() => {
  const tg = window.Telegram && window.Telegram.WebApp;
  if (tg) {
    tg.ready();
    tg.expand();
  }

  const WORLD_W = 1280, WORLD_H = 620;

  const SEA_RECT = { x: 0, y: 0, w: 220, h: WORLD_H };
  const VIP_RECT = { x: 0, y: 0, w: 220, h: 125 };
  const BEACH_RECT = { x: 220, y: 0, w: 640, h: WORLD_H };
  const ROAD_RECT = { x: 860, y: 0, w: 420, h: WORLD_H };
  const BARRIER_RECT = { x: 852, y: 230, w: 24, h: 160 };

  const ESTHET_QUOTES = [
    "Ты даже не с кубани? Позор!",
    "Не дыши на E39, колхозник!",
    "Ни капли масла на асфальте — это эталон!",
    "«Макан» играет громче твоих оправданий!",
  ];
  const SILL_QUOTES = [
    "Да кто так пороги тыкает?!",
    "Там же скотч заводской был!",
    "Мой бардачок! Моя кассета!",
  ];

  function rectContains(r, x, y) {
    return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
  }
  function rectsOverlap(a, b) {
    return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  }
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function hypot(x, y) { return Math.hypot(x, y); }

  const ASSET_NAMES = [
    "player", "guard", "guard_dizzy", "esthet", "crowd",
    "e39", "niva", "e34", "algae", "screwdriver",
    "fake_bill", "fake_pass", "money", "cheburek"
  ];
  const sprites = {};
  for (const name of ASSET_NAMES) {
    const img = new Image();
    img.src = `./assets/${name}.png`;
    img.loadedOk = false;
    img.onload = () => { img.loadedOk = true; };
    sprites[name] = img;
  }

  const stageWrap = document.getElementById("stage-wrap");
  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");
  const endBar = document.getElementById("end-bar");

  const hudEls = {
    hp: document.getElementById("hud-hp"),
    stam: document.getElementById("hud-stam"),
    money: document.getElementById("hud-money"),
    score: document.getElementById("hud-score"),
    beach: document.getElementById("hud-beach"),
    sills: document.getElementById("hud-sills"),
    inv: document.getElementById("hud-inv"),
    msg: document.getElementById("hud-msg"),
  };

  let viewW = 600, viewH = 800, dpr = 1;
  let camera = { x: 1140, y: 310, scale: 1, offsetX: 0, offsetY: 0 };

  function syncViewportHeight() {
    const h = (tg && tg.viewportStableHeight) ? tg.viewportStableHeight : window.innerHeight;
    document.documentElement.style.setProperty("--tg-viewport-stable-height", `${h}px`);
  }
  function resizeCanvas() {
    syncViewportHeight();
    const rect = stageWrap.getBoundingClientRect();
    viewW = Math.max(160, Math.floor(rect.width));
    viewH = Math.max(140, Math.floor(rect.height));
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(viewW * dpr);
    canvas.height = Math.round(viewH * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  window.addEventListener("resize", resizeCanvas);
  if (tg && tg.onEvent) {
    tg.onEvent("viewportChanged", resizeCanvas);
  }
  if (window.ResizeObserver) {
    new ResizeObserver(resizeCanvas).observe(stageWrap);
  }
  resizeCanvas();

  const keys = Object.create(null);
  const touchDir = { up: false, down: false, left: false, right: false };

  const game = {
    season: 1,
    level: 1,
    vipUnlocked: false,
    stolenE39: false,
    state: "playing",
    labor: null,
    pauseReason: null,
    barrierPauseActive: false,
    bossPauseActive: false,
    fenceSegments: [],
    guards: [],
    cameras: [],
    crowd: [],
    pickups: [],
    boss: null,
    resetRun(keepSeason = true) {
      if (!keepSeason) {
        this.season = 1;
        this.level = 1;
        this.stolenE39 = false;
      }
      this.vipUnlocked = false;
      this.playerX = 1140;
      this.playerY = 310;
      this.playerHp = 100;
      this.playerStamina = 100;
      this.money = 120;
      this.score = 0;
      this.passedBarrier = false;
      this.barrierOpenTimer = 0;
      this.beachSurvival = 0;
      this.beachGoal = 35 + (this.level - 1) * 10;
      this.hidingMode = null;
      this.disguiseTimer = 0;
      this.dashTimer = 0;
      this.invulnTimer = 0;
      this.inventory = {
        fake_bill: 1,
        dolphin_suit: 0,
        palm_branch: 0,
        alcohol: 1,
        fake_pass: 0,
        screwdriver: 0,
      };
      this.message = "Прорвись через шлагбаум (1-3 тактика), выживи на пляже и не дай Эстету поймать себя!";
      this.msgTimer = 10;
      this.state = "playing";
      this.labor = null;
      this.pauseReason = null;
      this.barrierPauseActive = false;
      this.bossPauseActive = false;
      this.fenceSegments = this.buildFence();
      this.guards = this.spawnGuards();
      this.cameras = this.spawnCameras();
      this.crowd = this.spawnCrowd();
      this.pickups = this.spawnPickups();
      this.boss = {
        x: 960, y: 310, mode: "e39", sillHp: 100, sillHitsTotal: 0,
        panicTimer: 0, lootClaimed: false, blocking: false, cooldown: 0,
        quote: "", quoteTimer: 0,
      };
      if (this.stolenE39) {
        this.boss.mode = "e34_boss";
        this.boss.sillHp = 999;
        this.boss.quote = "Я вернулся на реставрированном E34 с бронепорогами!";
        this.boss.quoteTimer = 5;
      }
      const fitScale = Math.min(viewW / WORLD_W, viewH / WORLD_H);
      camera.scale = fitScale;
      camera.x = WORLD_W * 0.5;
      camera.y = WORLD_H * 0.5;
      camera.offsetX = (viewW - WORLD_W * fitScale) * 0.5;
      camera.offsetY = (viewH - WORLD_H * fitScale) * 0.5;
    },
    setMsg(text, duration = 3.2) {
      this.message = text;
      this.msgTimer = duration;
    },
    buildFence() {
      const t = 10;
      const segs = [
        { x: BEACH_RECT.x, y: 0, w: BEACH_RECT.w + t, h: t },
        { x: BEACH_RECT.x, y: WORLD_H - t, w: BEACH_RECT.w + t, h: t },
        { x: ROAD_RECT.x, y: 0, w: t, h: BARRIER_RECT.y },
        { x: ROAD_RECT.x, y: BARRIER_RECT.y + BARRIER_RECT.h, w: t, h: WORLD_H - (BARRIER_RECT.y + BARRIER_RECT.h) },
        { x: VIP_RECT.x + VIP_RECT.w - t, y: 0, w: t, h: VIP_RECT.h },
      ];
      if (this.vipUnlocked) {
        segs.push({ x: 0, y: VIP_RECT.h - t, w: VIP_RECT.w / 2 - 28, h: t });
        segs.push({ x: VIP_RECT.w / 2 + 28, y: VIP_RECT.h - t, w: VIP_RECT.w / 2 - 18, h: t });
      } else {
        segs.push({ x: 0, y: VIP_RECT.h - t, w: VIP_RECT.w, h: t });
      }
      return segs;
    },
    spawnGuards() {
      const count = 4 + this.level;
      const arr = [];
      for (let i = 0; i < count; i++) {
        arr.push({
          x: BEACH_RECT.x + 28 + Math.random() * (BEACH_RECT.w - 56),
          y: 28 + Math.random() * (WORLD_H - 56),
          state: "patrol",
          timer: 0,
          speed: 25 + this.level * 12,
          angle: Math.random() * Math.PI * 2,
        });
      }
      return arr;
    },
    spawnCameras() {
      const cams = [
        { x: 875, y: 190, angle: Math.PI * 0.85, fov: 0.35, disabledTimer: 0 },
        { x: 875, y: 430, angle: Math.PI * 1.15, fov: 0.35, disabledTimer: 0 },
        { x: 540, y: 60, angle: Math.PI * 0.5, fov: 0.35, disabledTimer: 0 },
      ];
      if (this.level >= 2) cams.push({ x: 540, y: WORLD_H - 60, angle: -Math.PI * 0.5, fov: 0.35, disabledTimer: 0 });
      return cams;
    },
    spawnCrowd() {
      const palette = ["#eb785f", "#6ec396", "#f5c85a", "#9b82e1", "#e69bbe"];
      return Array.from({ length: 14 }, () => ({
        x: 280 + Math.random() * 510,
        y: 80 + Math.random() * (WORLD_H - 160),
        color: palette[Math.floor(Math.random() * palette.length)],
      }));
    },
    spawnPickups() {
      return [
        { x: 1180, y: 110, kind: "screwdriver", collected: false },
        { x: 990, y: 540, kind: "fake_bill", collected: false },
        { x: 670, y: 140, kind: "fake_pass", collected: false },
        { x: 420, y: 490, kind: "money", collected: false },
        { x: 790, y: 520, kind: "screwdriver", collected: false },
        { x: 330, y: 190, kind: "cheburek", collected: false },
        { x: 560, y: 460, kind: "cheburek", collected: false },
        { x: 770, y: 160, kind: "cheburek", collected: false },
      ];
    },
    tryBarrierTactic(tactic) {
      if (this.passedBarrier) return;
      const dist = hypot(this.playerX - (BARRIER_RECT.x + BARRIER_RECT.w / 2), this.playerY - (BARRIER_RECT.y + BARRIER_RECT.h / 2));
      if (dist > 150) return this.setMsg("Подойди ближе к шлагбауму!");
      if (tactic === "stealth") {
        if (this.inventory.fake_bill > 0) {
          this.inventory.fake_bill -= 1;
          this.barrierOpenTimer = 5.0;
          this.barrierPauseActive = false;
          this.score += 150;
          this.setMsg("Стелс: подкупил охрану фальшивкой! Проход открыт.");
        } else if (this.inventory.dolphin_suit > 0 || this.inventory.palm_branch > 0) {
          this.disguiseTimer = 7.0;
          this.barrierOpenTimer = 4.0;
          this.passedBarrier = true;
          this.barrierPauseActive = false;
          this.score += 120;
          this.setMsg("Стелс: проскочил в маскировке!");
        } else {
          this.setMsg("Нужна фальшивка или маскировка (купи в магазине [B]).");
        }
      } else if (tactic === "speed") {
        if (this.playerStamina >= 35) {
          this.playerStamina -= 35;
          this.dashTimer = 1.1;
          this.barrierOpenTimer = 3.5;
          this.barrierPauseActive = false;
          this.invulnTimer = 0.8;
          this.setMsg("Скорость: рывок через барьер!");
        } else {
          this.setMsg("Мало выносливости для рывка!");
        }
      } else if (tactic === "hack") {
        for (const cam of this.cameras) cam.disabledTimer = 9.0;
        this.barrierOpenTimer = 5.5;
        this.score += 180;
        this.playerStamina = Math.max(0, this.playerStamina - 30);
        this.setMsg("Хакинг: камеры отключены, шлагбаум поднят!");
      }
    },
    useAlcohol() {
      if (this.inventory.alcohol <= 0) return this.setMsg("Нет алкоголя для отвлечения!");
      this.inventory.alcohol -= 1;
      for (const g of this.guards) {
        if (hypot(g.x - this.playerX, g.y - this.playerY) < 260) {
          g.state = "distracted";
          g.timer = 5.5;
        }
      }
      this.setMsg("Бросил бутылку — ближние кубаноиды отвлеклись!");
    },
    useFakePass() {
      if (this.inventory.fake_pass <= 0) return this.setMsg("Нет поддельного пропуска!");
      this.inventory.fake_pass -= 1;
      this.invulnTimer = 6.0;
      this.setMsg("Предъявил поддельный пропуск — проверяльщики отстали на 6 сек.");
    },
    pokeEsthetSills() {
      const dist = hypot(this.playerX - this.boss.x, this.playerY - this.boss.y);
      if (dist > 85) return this.setMsg("Подойди ближе к BMW Эстета!");
      if (this.inventory.screwdriver <= 0) return this.setMsg("Нужна отвёртка (найди в гараже или купи в [B])!");
      if (this.boss.mode === "e34_boss") return this.setMsg("Отвёртка отскакивает от бронированных порогов E34!");
      this.boss.sillHp -= 35;
      this.boss.sillHitsTotal += 1;
      this.bossPauseActive = false;
      this.score += 100;
      this.boss.quote = SILL_QUOTES[Math.floor(Math.random() * SILL_QUOTES.length)];
      this.boss.quoteTimer = 3.0;
      if (this.boss.sillHp <= 0) {
        this.boss.sillHp = 0;
        this.boss.panicTimer = 30.0;
        this.boss.mode = "panicked";
        this.setMsg("Пороги в решето! Эстет в истерике — 30 сек на побег или [F] бардачок!");
      } else {
        this.setMsg(`Тык! Ржавые пороги E39: ${this.boss.sillHp}% целостности.`);
      }
    },
    lootGlovebox() {
      const dist = hypot(this.playerX - this.boss.x, this.playerY - this.boss.y);
      if (dist > 95 || this.boss.mode !== "panicked") return this.setMsg("Бардачок доступен только во время истерики Эстета!");
      if (this.boss.lootClaimed) return this.setMsg("Бардачок уже пуст (кассета «Группа крови» у тебя).");
      this.boss.lootClaimed = true;
      this.money += 250;
      this.inventory.fake_pass += 2;
      this.score += 300;
      this.setMsg("Ограбил бардачок: +250₽, +2 пропуска и кассета «Группа крови»!");
    },
    stealE39Ending() {
      const dist = hypot(this.playerX - this.boss.x, this.playerY - this.boss.y);
      if (dist < 95 && this.boss.mode === "panicked") {
        this.stolenE39 = true;
        this.vipUnlocked = true;
        this.fenceSegments = this.buildFence();
        this.state = "victory";
        this.setMsg("Угнал E39 в закат под «Спокойную ночь»! В следующем сезоне жди E34.");
      }
    },
    buyItem(key, cost) {
      if (this.money < cost) return this.setMsg("Не хватает денег!");
      this.money -= cost;
      if (key === "heal") {
        this.playerHp = Math.min(100, this.playerHp + 45);
        this.setMsg("Подлечился чебуреком (+45 HP).");
      } else {
        this.inventory[key] = (this.inventory[key] || 0) + 1;
        this.setMsg(`Куплено: ${key}.`);
      }
    },
    onCaught(reason) {
      if (this.invulnTimer > 0 || this.hidingMode === "dead") return;
      if (this.inventory.fake_pass > 0) return this.useFakePass();
      this.invulnTimer = 1.6;
      this.playerX = Math.min(WORLD_W - 60, this.playerX + 120);
      if (reason === "кубаноид") {
        const target = 12 + this.level * 2;
        const bounds = { x: 236, y: 18, w: 616, h: WORLD_H - 36 };
        const algae = Array.from({ length: target + 4 }, () => ({
          x: bounds.x + Math.random() * (bounds.w - 42),
          y: bounds.y + Math.random() * (bounds.h - 26),
          w: 42, h: 26,
        }));
        this.labor = { target, cleared: 0, timeLeft: 18.0, bounds, algae };
        this.state = "labor";
        this.setMsg("Поймал кубаноид! Очисти пляж от водорослей: успеешь — +80₽, нет — -35 HP.");
        return;
      }
      this.playerHp -= 35;
      if (this.playerHp <= 0) {
        this.playerHp = 0;
        this.state = "gameover";
        this.setMsg(`Кубаноиды отмудохали (${reason}).`);
      } else {
        this.setMsg(`Получил пиздюлей (${reason})! -35 HP.`);
      }
    },
    update(dt) {
      if (this.msgTimer > 0) this.msgTimer -= dt;
      if (this.state === "labor" && this.labor) {
        this.labor.timeLeft -= dt;
        if (this.labor.cleared >= this.labor.target) {
          this.money += 80; this.invulnTimer = 1.6; this.state = "playing"; this.labor = null;
          this.setMsg("Пляж чист! +80₽, HP не пострадало.");
        } else if (this.labor.timeLeft <= 0) {
          this.playerHp -= 35; this.invulnTimer = 1.6; this.state = "playing"; this.labor = null;
          if (this.playerHp <= 0) { this.playerHp = 0; this.state = "gameover"; this.setMsg("Не успел убрать водоросли — добили (-35 HP)."); }
          else this.setMsg("Не успел убрать водоросли — добавили по шее (-35 HP).");
        }
        return;
      }
      if (this.state !== "playing") return;

      this.disguiseTimer = Math.max(0, this.disguiseTimer - dt);
      this.dashTimer = Math.max(0, this.dashTimer - dt);
      this.invulnTimer = Math.max(0, this.invulnTimer - dt);
      const prevBarrier = this.barrierOpenTimer;
      this.barrierOpenTimer = Math.max(0, this.barrierOpenTimer - dt);
      if (prevBarrier > 0 && this.barrierOpenTimer === 0) {
        this.passedBarrier = this.playerX < BARRIER_RECT.x - 10;
      }

      let dx = ((keys["KeyD"] || keys["ArrowRight"] || touchDir.right) ? 1 : 0) - ((keys["KeyA"] || keys["ArrowLeft"] || touchDir.left) ? 1 : 0);
      let dy = ((keys["KeyS"] || keys["ArrowDown"] || touchDir.down) ? 1 : 0) - ((keys["KeyW"] || keys["ArrowUp"] || touchDir.up) ? 1 : 0);
      const len = hypot(dx, dy);
      if (len > 0) { dx /= len; dy /= len; }

      let speed = 215;
      if (this.dashTimer > 0) speed = 390;
      else if (this.hidingMode === "water") speed = 115;
      else if (this.hidingMode === "dead") speed = 0;

      if (this.boss.mode === "revenge_niva" && hypot(this.playerX - this.boss.x, this.playerY - this.boss.y) < 260) {
        speed *= 0.62;
      }

      if (speed > 0) {
        const nx = clamp(this.playerX + dx * speed * dt, 18, WORLD_W - 18);
        const ny = clamp(this.playerY + dy * speed * dt, 18, WORLD_H - 18);
        const pRect = { x: nx - 14, y: ny - 14, w: 28, h: 28 };
        let blocked = this.fenceSegments.some(seg => rectsOverlap(pRect, seg));
        if (this.barrierOpenTimer <= 0 && rectsOverlap(pRect, BARRIER_RECT)) {
          this.playerX = this.playerX < BARRIER_RECT.x + BARRIER_RECT.w / 2 ? BARRIER_RECT.x - 16 : BARRIER_RECT.x + BARRIER_RECT.w + 16;
          blocked = true;
        }
        if (this.boss.blocking && rectsOverlap(pRect, { x: this.boss.x - 46, y: this.boss.y - 24, w: 92, h: 48 })) {
          blocked = true;
        }
        if (!blocked) { this.playerX = nx; this.playerY = ny; }
        else this.playerStamina = Math.min(100, this.playerStamina + 14 * dt);
      } else {
        this.playerStamina = Math.min(100, this.playerStamina + 18 * dt);
      }

      const inWater = rectContains(SEA_RECT, this.playerX, this.playerY);
      const inCrowd = this.crowd.some(c => hypot(this.playerX - c.x, this.playerY - c.y) < 55);
      if (keys["KeyX"]) this.hidingMode = "dead";
      else if (inWater) this.hidingMode = "water";
      else if (inCrowd && len === 0) this.hidingMode = "crowd";
      else this.hidingMode = null;

      for (const item of this.pickups) {
        if (!item.collected && hypot(this.playerX - item.x, this.playerY - item.y) < 30) {
          item.collected = true;
          if (item.kind === "money") { this.money += 100; this.setMsg("Нашёл 100₽ в песке!"); }
          else if (item.kind === "cheburek") { this.playerHp = Math.min(100, this.playerHp + 45); this.setMsg("Съел пляжный чебурек! +45 HP."); }
          else { this.inventory[item.kind] = (this.inventory[item.kind] || 0) + 1; this.setMsg(`Подобрал: ${item.kind}!`); }
        }
      }

      if (rectContains(BEACH_RECT, this.playerX, this.playerY)) {
        this.beachSurvival += dt;
        if (this.beachSurvival >= this.beachGoal && !this.vipUnlocked) {
          this.vipUnlocked = true;
          this.fenceSegments = this.buildFence();
          this.setMsg("Открыт проход к VIP-пляжу! Плыви вверх-влево.");
        }
      }
      if (this.vipUnlocked && rectContains(VIP_RECT, this.playerX, this.playerY)) {
        this.state = "victory";
        this.setMsg("Победа! Ты в VIP-зоне... пока кубаноиды не прорвались.");
      }

      const hidden = this.hidingMode === "water" || this.hidingMode === "crowd" || this.hidingMode === "dead" || this.disguiseTimer > 0;
      for (const cam of this.cameras) {
        if (cam.disabledTimer > 0) { cam.disabledTimer = Math.max(0, cam.disabledTimer - dt); continue; }
        cam.angle += (0.55 / 1.5) * dt;
        const dxC = this.playerX - cam.x, dyC = this.playerY - cam.y;
        if (hypot(dxC, dyC) < 240 && !hidden) {
          const ang = Math.atan2(dyC, dxC);
          const diff = Math.abs(((ang - cam.angle + Math.PI) % (Math.PI * 2)) - Math.PI);
          if (diff < cam.fov * 0.5) {
            for (const g of this.guards) if (g.state !== "distracted") g.state = "chase";
            this.setMsg("Камера засекла! Кубаноиды направлены к тебе.", 1.5);
          }
        }
      }

      const nearBarrier = !this.passedBarrier && hypot(this.playerX - (BARRIER_RECT.x + 12), this.playerY - (BARRIER_RECT.y + 80)) <= 150;
      this.barrierPauseActive = nearBarrier && (keys["Digit1"] || keys["Digit2"] || keys["Digit3"] || this.barrierPauseActive);
      const nearBoss = this.inventory.screwdriver > 0 && this.boss.mode !== "e34_boss" && hypot(this.playerX - this.boss.x, this.playerY - this.boss.y) <= 85;
      this.bossPauseActive = nearBoss && this.boss.sillHp > 0 && this.boss.mode !== "panicked";
      const pauseEnemies = this.barrierPauseActive || this.bossPauseActive;
      this.pauseReason = this.barrierPauseActive
        ? "ПАУЗА: шлагбаум (1/2/3 — открыть)"
        : (this.bossPauseActive ? "ПАУЗА: пороги E39 (T — проткнуть)" : null);

      for (const g of this.guards) {
        if (g.state === "distracted") { g.timer -= dt; if (g.timer <= 0) g.state = "patrol"; continue; }
        const dist = hypot(this.playerX - g.x, this.playerY - g.y);
        if (dist < 210 && !hidden && rectContains(BEACH_RECT, this.playerX, this.playerY)) g.state = "chase";
        else if (dist > 320 || hidden || !rectContains(BEACH_RECT, this.playerX, this.playerY)) g.state = "patrol";
        if (pauseEnemies) { if (g.state === "chase" && dist < 28) this.onCaught("кубаноид"); continue; }
        if (g.state === "chase") {
          const ang = Math.atan2(this.playerY - g.y, this.playerX - g.x);
          g.x += Math.cos(ang) * g.speed * dt; g.y += Math.sin(ang) * g.speed * dt;
          if (dist < 28) this.onCaught("кубаноид");
        } else {
          g.x += Math.cos(g.angle) * g.speed * 0.35 * dt; g.y += Math.sin(g.angle) * g.speed * 0.35 * dt;
          if (Math.random() < 0.02) g.angle = Math.random() * Math.PI * 2;
        }
        g.x = clamp(g.x, BEACH_RECT.x + 19, BEACH_RECT.x + BEACH_RECT.w - 19);
        g.y = clamp(g.y, 19, WORLD_H - 19);
      }

      if (!pauseEnemies) {
        const b = this.boss;
        if (b.quoteTimer > 0) b.quoteTimer -= dt;
        if (b.mode === "panicked") {
          b.blocking = false; b.panicTimer -= dt; b.x += Math.sin(performance.now() * 0.008) * 35 * dt;
          if (b.panicTimer <= 0) {
            if (b.sillHitsTotal >= 6) { b.mode = "revenge_niva"; b.quote = "МЕСТЬ ЭСТЕТА! Как ставил фары от гелика на ниву!"; b.quoteTimer = 5; }
            else { b.mode = "e39"; b.sillHp = 100; }
          }
        } else if (b.mode === "revenge_niva") {
          b.blocking = false;
          const ang = Math.atan2(this.playerY - b.y, this.playerX - b.x);
          b.x += Math.cos(ang) * 165 * dt; b.y += Math.sin(ang) * 165 * dt;
          const inSea = rectContains(SEA_RECT, this.playerX, this.playerY) || rectContains(VIP_RECT, this.playerX, this.playerY);
          if (!inSea && hypot(this.playerX - b.x, this.playerY - b.y) < 42) this.onCaught("кенгурятник «Нивы»");
        } else {
          const distP = hypot(this.playerX - b.x, this.playerY - b.y);
          if (distP < 220 && !hidden) {
            b.blocking = true;
            if (b.cooldown <= 0) {
              b.quote = ESTHET_QUOTES[Math.floor(Math.random() * ESTHET_QUOTES.length)];
              b.quoteTimer = 3; b.cooldown = 5.5;
              for (const g of this.guards.slice(0, 2)) g.state = "chase";
            }
          } else { b.blocking = false; b.y += Math.sin(performance.now() * 0.0012) * 45 * dt; }
          b.cooldown = Math.max(0, b.cooldown - dt);
        }
      }

      // Полное вписывание игрового мира (1280x620) в экран без выхода за границы
      const fitScale = Math.min(viewW / WORLD_W, viewH / WORLD_H);
      camera.scale = fitScale;
      camera.x = WORLD_W * 0.5;
      camera.y = WORLD_H * 0.5;
      camera.offsetX = (viewW - WORLD_W * fitScale) * 0.5;
      camera.offsetY = (viewH - WORLD_H * fitScale) * 0.5;
    },
    syncHud() {
      const b = this.boss;
      hudEls.hp.textContent = `HP: ${this.playerHp}`;
      hudEls.stam.textContent = `Стам: ${Math.floor(this.playerStamina)}`;
      hudEls.money.textContent = `₽: ${this.money}`;
      hudEls.score.textContent = `Очки: ${this.score}`;
      hudEls.beach.textContent = `Пляж: ${this.beachSurvival.toFixed(1)}/${this.beachGoal.toFixed(0)}с`;
      hudEls.sills.textContent = `E39: ${b.sillHp}%`;
      hudEls.inv.textContent = `Фальш:${this.inventory.fake_bill} Отв:${this.inventory.screwdriver} Проп:${this.inventory.fake_pass} Алко:${this.inventory.alcohol}`;
      hudEls.msg.textContent = this.pauseReason || (this.msgTimer > 0 ? this.message : `Сезон ${this.season} Ур.${this.level} • Скрытие: ${this.hidingMode || "нет"}`);
      endBar.classList.toggle("visible", this.state === "victory" || this.state === "gameover");
    },
    drawSprite(key, cx, cy, w, h, fallbackColor) {
      const img = sprites[key];
      if (img && img.loadedOk) {
        ctx.drawImage(img, cx - w / 2, cy - h / 2, w, h);
      } else {
        ctx.fillStyle = fallbackColor;
        ctx.beginPath(); ctx.ellipse(cx, cy, w / 2, h / 2, 0, 0, Math.PI * 2); ctx.fill();
      }
    },
    draw() {
      this.syncHud();
      ctx.fillStyle = "#161920";
      ctx.fillRect(0, 0, viewW, viewH);

      ctx.save();
      ctx.translate(camera.offsetX, camera.offsetY);
      ctx.scale(camera.scale, camera.scale);

      ctx.fillStyle = "#e8ce94"; ctx.fillRect(0, 0, WORLD_W, WORLD_H);
      ctx.fillStyle = "#2276b0"; ctx.fillRect(SEA_RECT.x, SEA_RECT.y, SEA_RECT.w, SEA_RECT.h);
      ctx.fillStyle = "#30a8b9"; ctx.fillRect(VIP_RECT.x, VIP_RECT.y, VIP_RECT.w, VIP_RECT.h);
      ctx.fillStyle = "#484c54"; ctx.fillRect(ROAD_RECT.x, ROAD_RECT.y, ROAD_RECT.w, ROAD_RECT.h);

      ctx.fillStyle = "#fff5be"; ctx.font = "bold 38px Arial"; ctx.textAlign = "center";
      ctx.fillText("VIP", VIP_RECT.x + VIP_RECT.w / 2, VIP_RECT.y + VIP_RECT.h / 2 + 12);
      ctx.textAlign = "left";

      ctx.fillStyle = "#dcd7be";
      for (let y = 20; y < WORLD_H; y += 60) ctx.fillRect(1070, y, 8, 32);

      ctx.fillStyle = "#787e86";
      for (const seg of this.fenceSegments) ctx.fillRect(seg.x, seg.y, seg.w, seg.h);
      ctx.fillStyle = this.barrierOpenTimer > 0 ? "#48d282" : "#e14137";
      ctx.fillRect(BARRIER_RECT.x, BARRIER_RECT.y, BARRIER_RECT.w, BARRIER_RECT.h);

      for (const c of this.crowd) this.drawSprite("crowd", c.x, c.y, 32, 32, c.color);
      for (const item of this.pickups) if (!item.collected) this.drawSprite(item.kind, item.x, item.y, 30, 30, "#ffc436");

      for (const cam of this.cameras) {
        ctx.fillStyle = cam.disabledTimer > 0 ? "rgba(90,90,90,0.45)" : "rgba(255,240,120,0.28)";
        ctx.beginPath();
        ctx.moveTo(cam.x, cam.y);
        ctx.lineTo(cam.x + Math.cos(cam.angle - cam.fov / 2) * 230, cam.y + Math.sin(cam.angle - cam.fov / 2) * 230);
        ctx.lineTo(cam.x + Math.cos(cam.angle + cam.fov / 2) * 230, cam.y + Math.sin(cam.angle + cam.fov / 2) * 230);
        ctx.closePath(); ctx.fill();
        ctx.fillStyle = "#1e1e1e"; ctx.beginPath(); ctx.arc(cam.x, cam.y, 8, 0, Math.PI * 2); ctx.fill();
      }

      for (const g of this.guards) {
        this.drawSprite(g.state === "distracted" ? "guard_dizzy" : "guard", g.x, g.y, 38, 38, "#c33737");
      }

      const b = this.boss;
      const carKey = b.mode === "e34_boss" ? "e34" : (b.mode === "revenge_niva" ? "niva" : "e39");
      this.drawSprite(carKey, b.x, b.y, 96, 52, "#282d37");
      this.drawSprite("esthet", b.x, b.y + 26, 30, 30, "#ebc03c");
      if (b.quoteTimer > 0 && b.quote) {
        ctx.font = "18px Arial";
        const w = ctx.measureText(b.quote).width + 12;
        ctx.fillStyle = "#141419"; ctx.fillRect(b.x - w / 2, b.y - 54, w, 24);
        ctx.fillStyle = "#fffadc"; ctx.fillText(b.quote, b.x - w / 2 + 6, b.y - 36);
      }

      this.drawSprite("player", this.playerX, this.playerY, 36, 36, "#46e1af");

      if (this.state === "labor" && this.labor) {
        const l = this.labor;
        ctx.fillStyle = "#e8ce94"; ctx.fillRect(l.bounds.x, l.bounds.y, l.bounds.w, l.bounds.h);
        ctx.strokeStyle = "#48d282"; ctx.lineWidth = 3; ctx.strokeRect(l.bounds.x, l.bounds.y, l.bounds.w, l.bounds.h);
        ctx.fillStyle = "#142d2a"; ctx.fillRect(240, 16, 660, 74);
        ctx.fillStyle = "#48d282"; ctx.font = "bold 20px Arial"; ctx.fillText("ПРИНУДИТЕЛЬНЫЕ РАБОТЫ: ВОДОРОСЛИ НА ПЛЯЖЕ", 258, 42);
        ctx.fillStyle = "#f0f2f6"; ctx.font = "18px Arial"; ctx.fillText(`Кликай по водорослям: ${l.cleared}/${l.target} | Время: ${l.timeLeft.toFixed(1)}с`, 258, 72);
        for (const r of l.algae) this.drawSprite("algae", r.x + r.w / 2, r.y + r.h / 2, r.w, r.h, "#2da55f");
      }

      ctx.restore();

      // Адаптивные оверлеи магазина и финала по центру экрана
      if (this.state === "shop") {
        const pw = Math.min(viewW - 24, 620);
        const ph = Math.min(viewH - 24, 410);
        const px = (viewW - pw) * 0.5;
        const py = (viewH - ph) * 0.5;
        ctx.fillStyle = "#191d26"; ctx.fillRect(px, py, pw, ph);
        ctx.strokeStyle = "#ffc436"; ctx.lineWidth = 2; ctx.strokeRect(px, py, pw, ph);
        ctx.fillStyle = "#ffc436"; ctx.font = "bold 22px Arial"; ctx.fillText("МАГАЗИН [B — закрыть]", px + 18, py + 36);
        const rows = [
          "[Z] Фальшивка — 90₽",
          "[C] Дельфин — 180₽",
          "[V] Пальма — 70₽",
          "[N] Алко — 80₽",
          "[M] Отвёртка — 110₽",
          "[H] Чебурек (+45 HP) — 60₽",
        ];
        ctx.fillStyle = "#f0f2f6"; ctx.font = "bold 18px Arial";
        rows.forEach((r, i) => ctx.fillText(r, px + 22, py + 82 + i * 48));
      } else if (this.state === "victory" || this.state === "gameover") {
        const pw = Math.min(viewW - 24, 620);
        const ph = Math.min(viewH - 24, 270);
        const px = (viewW - pw) * 0.5;
        const py = (viewH - ph) * 0.5;
        ctx.fillStyle = "#12141a"; ctx.fillRect(px, py, pw, ph);
        ctx.strokeStyle = this.state === "victory" ? "#48d282" : "#eb4848";
        ctx.lineWidth = 2; ctx.strokeRect(px, py, pw, ph);
        ctx.fillStyle = this.state === "victory" ? "#48d282" : "#eb4848";
        ctx.font = "bold 30px Arial"; ctx.fillText(this.state === "victory" ? "ПОБЕДА!" : "ПОРАЖЕНИЕ", px + 20, py + 48);
        ctx.fillStyle = "#f0f2f6"; ctx.font = "16px Arial";
        ctx.fillText(this.message.slice(0, 56), px + 20, py + 95);
        ctx.fillStyle = "#ffc436"; ctx.font = "bold 15px Arial";
        ctx.fillText("Используйте кнопки [R] / [Enter] внизу или клавиши", px + 20, py + 150);
      }
    }
  };

  function screenToWorld(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    return {
      sx,
      sy,
      wx: (sx - camera.offsetX) / camera.scale,
      wy: (sy - camera.offsetY) / camera.scale,
    };
  }

  canvas.addEventListener("pointerdown", (e) => {
    const pt = screenToWorld(e.clientX, e.clientY);
    if (game.state === "labor" && game.labor) {
      const idx = game.labor.algae.findIndex(r => rectContains(r, pt.wx, pt.wy));
      if (idx !== -1) { game.labor.algae.splice(idx, 1); game.labor.cleared += 1; }
    } else if (game.state === "shop") {
      const pw = Math.min(viewW - 24, 620);
      const ph = Math.min(viewH - 24, 410);
      const px = (viewW - pw) * 0.5;
      const py = (viewH - ph) * 0.5;
      const map = [
        ["fake_bill", 90], ["dolphin_suit", 180], ["palm_branch", 70],
        ["alcohol", 80], ["screwdriver", 110], ["heal", 60],
      ];
      for (let i = 0; i < map.length; i++) {
        const y = py + 82 + i * 48;
        if (pt.sx >= px + 14 && pt.sx <= px + pw - 14 && pt.sy >= y - 24 && pt.sy <= y + 14) {
          game.buyItem(map[i][0], map[i][1]);
          break;
        }
      }
    }
  });

  function triggerAction(act) {
    if (act === "dead") {
      game.hidingMode = game.hidingMode === "dead" ? null : "dead";
      return;
    }
    if (act === "shop" && (game.state === "playing" || game.state === "shop")) {
      game.state = game.state === "playing" ? "shop" : "playing";
      return;
    }
    if (game.state === "playing") {
      if (act === "t1") game.tryBarrierTactic("stealth");
      else if (act === "t2") game.tryBarrierTactic("speed");
      else if (act === "t3") game.tryBarrierTactic("hack");
      else if (act === "q") game.useAlcohol();
      else if (act === "p") game.useFakePass();
      else if (act === "t") game.pokeEsthetSills();
      else if (act === "f") game.lootGlovebox();
      else if (act === "g") game.stealE39Ending();
    } else if (game.state === "victory" || game.state === "gameover") {
      if (act === "season") { game.season += 1; game.level += 1; game.resetRun(true); }
      if (act === "restart") game.resetRun(false);
    }
  }

  document.querySelectorAll("[data-dir]").forEach(btn => {
    const dir = btn.dataset.dir;
    const on = (e) => { e.preventDefault(); touchDir[dir] = true; btn.classList.add("active"); };
    const off = () => { touchDir[dir] = false; btn.classList.remove("active"); };
    btn.addEventListener("pointerdown", on);
    ["pointerup", "pointerleave", "pointercancel"].forEach(ev => btn.addEventListener(ev, off));
  });
  document.querySelectorAll("[data-act]").forEach(btn => {
    btn.addEventListener("pointerdown", (e) => { e.preventDefault(); triggerAction(btn.dataset.act); });
  });

  window.addEventListener("keydown", (e) => {
    keys[e.code] = true;
    if (e.code === "KeyB") triggerAction("shop");
    else if (game.state === "shop") {
      const shopMap = { KeyZ: ["fake_bill", 90], KeyC: ["dolphin_suit", 180], KeyV: ["palm_branch", 70], KeyN: ["alcohol", 80], KeyM: ["screwdriver", 110], KeyH: ["heal", 60] };
      if (shopMap[e.code]) game.buyItem(...shopMap[e.code]);
    } else if (game.state === "playing") {
      const map = { Digit1: "t1", Digit2: "t2", Digit3: "t3", KeyQ: "q", KeyP: "p", KeyT: "t", KeyF: "f", KeyG: "g" };
      if (map[e.code]) triggerAction(map[e.code]);
    } else if (game.state === "victory" || game.state === "gameover") {
      if (e.code === "KeyR") triggerAction("season");
      if (e.code === "Enter") triggerAction("restart");
    }
  });
  window.addEventListener("keyup", (e) => { keys[e.code] = false; });

  game.resetRun(false);
  let last = performance.now();
  function loop(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    game.update(dt);
    game.draw();
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);
})();
