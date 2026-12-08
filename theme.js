// Terminal // Spicetify theme script
// Adds a shell prompt to the top bar, runs games on the playback bar (the
// Chrome T-Rex, flappy, a shooter; on autopilot or played by you), sets
// .tty-playing for the spinner, and shows listening stats on Home.
// Reads Spotify's player state directly, so it doesn't depend on
// Spicetify.Player being hooked up.

(function terminal() {
  const S = window.Spicetify;
  const player = S?.Platform?.PlayerAPI;
  if (!player?._state || !S.Platform.History || !document.getElementById("main-view") || !document.querySelector("[data-testid=now-playing-bar]")) {
    setTimeout(terminal, 300);
    return;
  }

  const root = document.documentElement;
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  };

  // ---- Layout labels -------------------------------------------------------------
  //
  // Spotify labels the parts of its app (data-testid, element IDs) but not the
  // boxes around them, which the layout needs: the player bar's three columns,
  // the row under the timeline, and so on. The styles could find those boxes
  // themselves with CSS :has(), but Chrome re-checks :has() on every change
  // anywhere inside, which made the whole app sluggish. So the script finds
  // them a few times a second from Spotify's labels and tags them with ours.

  const labels = new Map();
  const label = (name, el) => {
    const old = labels.get(name);
    if (old === el && (!el || el.classList.contains(name))) return;
    if (old && old !== el) old.classList.remove(name);
    el?.classList.add(name);
    labels.set(name, el ?? null);
  };
  const labelAll = (name, els) => {
    for (const el of els) if (!el.classList.contains(name)) el.classList.add(name);
  };
  const childHolding = (parent, el) => {
    while (el && el.parentElement !== parent) el = el.parentElement;
    return el;
  };

  const labelLayout = () => {
    const app = document.getElementById("main-view")?.parentElement;
    label("tty-app", app);
    const bar = document.querySelector("[data-testid=now-playing-bar]");
    label("tty-player", bar?.parentElement);
    const controls = bar?.querySelector("[data-testid=player-controls]");
    const row = childHolding(bar, controls);
    label("tty-row", row);
    const columns = row ? [...row.children] : [];
    const center = columns.find((col) => col.contains(controls));
    const left = columns.find((col) => col !== center && col.querySelector("[data-testid=now-playing-widget], [data-testid=now-playing-widget-v2]"));
    const right = columns.find((col) => col !== center && col !== left);
    label("tty-left", left);
    label("tty-center", center);
    label("tty-right", right);
    label("tty-extra", right && [...right.children].find((child) => !child.classList.contains("tty-queue")));
    label("tty-playback", bar?.querySelector("[data-testid=playback-position]")?.parentElement);
    label("tty-home", document.querySelector("#global-nav-bar form[role=search]")?.parentElement?.previousElementSibling);
    const panel = document.getElementById("Desktop_PanelContainer_Id");
    label("tty-sidebar-peek", app && childHolding(app, panel) && [...childHolding(app, panel).children].find((child) => child.contains(panel)));
    labelAll("tty-topbar-bg", document.querySelectorAll("[data-testid=topbar] > :not(:has([data-testid=topbar-content-wrapper]))"));
    labelAll("tty-entity-bg", [...document.querySelectorAll("[data-testid=entity-header] > *")].filter((child) => !child.querySelector("h1")));
  };
  labelLayout();
  setInterval(labelLayout, 250);

  // A wait that keeps time when Spotify's window is hidden. Chrome slows a hidden
  // page's timers to about one a minute, which would stretch a three-second wait
  // into minutes. A worker's timer isn't slowed, so the wait runs there.
  let napper = null;
  const naps = new Map();
  let napCount = 0;
  const nap = (ms) =>
    new Promise((resolve) => {
      try {
        if (!napper) {
          napper = new Worker(URL.createObjectURL(new Blob(["onmessage = (e) => setTimeout(() => postMessage(e.data[0]), e.data[1]);"], { type: "text/javascript" })));
          napper.onmessage = (event) => {
            naps.get(event.data)?.();
            naps.delete(event.data);
          };
        }
        napCount += 1;
        naps.set(napCount, resolve);
        napper.postMessage([napCount, ms]);
      } catch {
        setTimeout(resolve, ms);
      }
    });

  const state = () => player._state ?? {};

  const position = (s) => {
    if (s.isPaused) return s.positionAsOfTimestamp ?? 0;
    const speed = typeof s.speed === "number" ? s.speed : 1;
    return (s.positionAsOfTimestamp ?? 0) + (Date.now() - (s.timestamp ?? Date.now())) * speed;
  };

  let userName = "user";
  S.Platform.UserAPI?.getUser?.()
    .then((user) => {
      const first = (user?.displayName ?? "").trim().split(/\s+/)[0].toLowerCase().replace(/[^a-z0-9._-]/g, "");
      if (first) userName = first;
    })
    .catch(() => {});

  // ---- Shell prompt in the top bar ------------------------------------------

  const prompt = el("div", "tty-prompt");
  prompt.setAttribute("aria-hidden", "true");
  const promptUser = el("span", "tty-prompt-user");
  const promptPath = el("span", "tty-prompt-path");
  prompt.append(promptUser, ":", promptPath, "$ ", el("span", "tty-cursor"));
  document.body.append(prompt);

  // "/playlist/37i9dQZF1DXcBWIGoYBM5M" -> "~/playlist".
  const cwd = () => {
    const section = (S.Platform.History.location?.pathname ?? "/").split("/").find(Boolean);
    return section ? `~/${section}` : "~";
  };

  const renderPrompt = () => {
    promptUser.textContent = `${userName}@spotify`;
    promptPath.textContent = cwd();
    // Sit right of the last button before the search box (back/forward, and
    // whatever Spotify adds beside them); hide if the search box gets close.
    const search = document.querySelector(":is(#global-nav-bar form[role=search])")?.getBoundingClientRect();
    const before = [...document.querySelectorAll("#global-nav-bar :is(button, a)")]
      .map((el) => el.getBoundingClientRect())
      .filter((r) => r.width && (!search || r.right < search.left - 40));
    const left = Math.max(210, ...before.map((r) => r.right)) + 16;
    prompt.style.left = `${left}px`;
    prompt.style.visibility = search && left + prompt.offsetWidth + 16 > search.left ? "hidden" : "visible";
  };

  // ---- Chrome T-Rex runner on the playback bar ------------------------------
  //
  // The sprite sheet and every game constant below come from Chromium's dino
  // game (components/neterror/resources/dino_game), Copyright The Chromium
  // Authors, BSD-style license:
  // https://source.chromium.org/chromium/chromium/src/+/main:LICENSE
  //
  // The game's own code isn't vendored: it's built around a keyboard, a T-Rex
  // parked at a fixed spot and a crash screen. This reimplements it on the same
  // sprites, physics, obstacle rules, hitboxes and frame timing, with two modes:
  //   auto: an autopilot plays while the T-Rex rides the song's playhead, and
  //         each track is a fresh run.
  //   play: you play. Jump with Up, duck with Down. Crashing pauses the song;
  //         resuming it (Space or Up) starts a new run.
  // Two more games (flappy, shooter) live further down with the same two
  // modes, and every game has easy, medium and hard levels.

  const SPRITE_SRC = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAACY4AAADCCAMAAADT9DSoAAAANlBMVEUAAADa2tr/////9/e5ubn39/dTU1P29vbv7+/+/v74+Pjw8PD///9ZWVlfX1/z8/P5+fn///9RgilMAAAAEnRSTlMA///////////////2////9gn80juWAAAR/UlEQVR4AezdAW+jOBPG8QcgVPv9P+xqHQPvu9nrTWWd1enNuY7D/ydpS+gwdqRq44yN0WUBAAAAAAAA06u/sVPPbZZ0/Ie5LNvIEWbRu11msCsK7duYZM4OcaWzf1+rVk13fbTpj1SctXMWZJHluSLYTmxlUBlVxJlkZz/py2a/txeV/o1qls9B3q55/TALAAAAHa16KeU340nT4+gKZq36LesYPMIsWmR2mbGuqGvZxqkrOsct+wNgOAYA2Gy6bysmEo3N/71HKhWzg+W1haTCZqdr06Blu5tSvS/GpLIhAAzHmsxMWyWsqJA980zxKinb+4zWxh4Zs46RIyoVosWqRGNcYRGOrJE2zCTjjzsD+SwysJLTFXdaRCjf+DA7P74yeTvmrdtUKCTWjr2uaZIAoHR7k5a3H+oLANZX+W4zdf4WjFmHP+IyrM616/ucQ+S1nFO3FWTn/r6Gsbi50Sb+3l+aykxk5Q5Mu9xstTshK20UL5MAMBwbzsmyXgCF22yD5OVx/EthAMBw7NSobP1Yh2qV7X4WyjF/shLMIio5Xrw2tsTrY/3XjQXiLPYMxFktLZ7v3O04azRYA/+z9stL3s0Zk/ibHkqvqUwA2Opzl9ock5B2J2Qtn50t5ky38txW6R8AhmM9xt4w/mrVnyMpB3I8MjyOKyyimqO9+r2O16sRswdZtv+HNN01KGRJK/1tmfdhbZ4Xq67AtoS11wDwcLsLAK49HEvhqvrU9O7Po2HudpVAq0Udn0bocfQ4DuRo0NOB7nXsULPrsG7s9MUZ/zouTV3Wj0lZq6Z7juyclFQe1yYh7ZxxXJvKBJvsd+XvTbKTQHxtc+u8WPXyJp3Fh8kkAAAAhmMxzu/G/WHWccF7HesWazVYswOw0l/L++zAvmP1Oy0BoLr5a8WmIsC9lasdBVgeE8sMgOHYFl4nczZ7lqRsPVez3Nle2/qxXrvhN8hh903CqmB7uGYX3x/sDOdzaLj/2BTNB8Ahf1NerNz+DgAAwHCs/Vox9hdr2Yp/tzFqYw1XrZ1C9KmYSdrKab+tOh+42XXldqxJFf8Q95VrN5lUucuzov4+gP5r3TDrwqb/E4BLur39KI57AYCVfccra7v65Lb1Y4HqU7O9wQbdocvqUezcD3PuR3HcCwCsTGEAYDf+v4+TCkn1M/Wz9d8l/7X1vvj7l+wAAMMxoMeu+vErAhW45nVB92O/JpXOxndVtr+78tTkiiu/fFlctnqvHXcBAOtYS/incq/9oNPyALic27xrmeef6goAVqFc21Vfy9Uot+ptXozVf/y76nuvWKox8Tbsmn2op23i3MW+eAAYjn11YuOsTlUAgN9ttoHt8jj+JQBgOAb+GOKrvLr0yiIWixngaZvUxd5lgf3jyQuGYw5n5RwANH1wW3LHOyNT5WUtvpBav6n2/dwcwR0BDMfy06wb8++XewRzG9aPlfWfwBUXqEpNMqczTq3j2t9dGYg7Ncnisuw/wOkuAGBX/n4A4CYAoDrWFQ5lrboiIGvVdM/Vebq6Mn6TNt+F23u8U1JU8aasqzGBftb7M38y7zA7P86y5SBvPG+p2dxNojoGADyzEsD4qI41GtP3Xze2+r8jxHPHOXKuofqY5aAcG9+hHzyzEgBWCQB4ZmVgpvLr85VXAYDhGLIOzZ9G/HbYfWYNWrFVOtdQ26F/0TMBz6x81uei5Opv6x9buVNe8to3jOSIKSXnWqpDDURaZe0YAAAA1bEOY++ee56tzv3Bao5GuQ9X1coTYfnmSt9irVj+rPUCxVnboZ/a2MjKzV0796RDZ+wO0Jb93AQ8S93p6NVqJR4AAACsHUO80neEIoqVYYEcplihVrRyHfv7g6u1qwTAPbNScXTIS94WNVCbI5r/dSXpGKjVSwKA2zz/tJ8f+efp3GFFZn/+pJbqPazP2Mb7WSYHsI783cYh3F52rvEyJlv+JrmPatQh442o1caiOcor5korPSxda2O2O1m3XrHzmP18QQBm5+gjW2yHVg+75noAYHuTljfpJgBogclKnjdpEcH1Z/5W1kArr10bszrYx9rY0nV3MuS//p3u2b+Va8mCt6EfzFefq03tp0TTp/eUe+cRskrkbZ+3vvfY5pyyTs62Z2ef7QqvDq0yHAOA2ywbHD+OfwnAeKiOdRh793C41niZLHO0zN20PmYttG/le+0d60+7ngfO3Y6zXheA1RmTu7Vq8QAAm698IpvKHsbfVHJflVr2s5yvBBg0Yli2m5cjonUr6wB/XFYfu3Kf8PHvebqrK8SrBtnieuUlb7F+bHMuo9yaDVdW/7vo1SrPrASA25setrcf6gkA1qG+2wzA1sDF16a5cjt2LLGIAFcrSXN9z31qUdW9+JcufcK5T/f1URs7/LNs9cjUOD4itbwqBdImXRpAdQwAbvbzdQFg7RhgtTHqY7YXf3muR5+Qle0nhv94yn3ykjf+2LD4vFn8HXdvdVZHAAAAWIf5bjOALHPE9zYL5u4vh3q7fH4ucMVejVia18aWyrn9S704JU36Y9LpijPt4zzOb42bKnFdAQDVMQC46YUBoDoGHFKz2tiuXYvnCosvrrcIRxvOVmL2IqPvnfyPvXvRkRMHogAKYdT//70ImH3WitHGkTXuCpQ4Z59NsD2iETE3hWGEujHXG/2m9zvwNH9HJVfVUaVjAADSsYajaJ1YOEbfjdl9fNinPWf/Rpv+BG6ZxsnGAOqTjgEASMcgaTWwSIiiRXo2tvf/VL85FYynHP/5d//TlfEsZv7TlXlPS86eqqyv9Yx5hX7123j3pPox6RgAgHRsfO5dp27suKx2Tj62T3tfi9hvMBv7yzJeaZZSMQfEFVm/tfpdJ6RjAABqx9pzb+Rj/VlXTz7WNjBGo0Xs+159Kd+sMqqrygz1Y/pVP7ZdOKp0rD4AQDqmfkySl+1Xb27ce1sM2L+R2oX0fOyNT0PO0+d4f5e9q3J+c38AascAAKRjcL98bBlokZnaLZ0VcNlA/dim39x+k+rH1t9WP7Y1JjsfP9nnuHTUS9MxAAA+Kt3btHGcjuRRd48Cqd1ym7xutN4rnsQc70/dGIDaMQAA6RjXO4rv8YAV1GLbafvy5vX258QkaE5LmGYrjvVSP9ZR8aPf/H5H6sfWod/jfnyjkuvoXGfs2lEvTccAAPi4yb2NNcd4bGYW2VjV+rHoR90YcK3ty+RmKzCqdAwAQO0YyMf2+He4dQXZnNDrrGqshfgzlsbnGv3+4+O/7du/KcjxvX6jz5sfh6gfa30e89E4CltqzXLre/1VJnZIxwAApGO9c+8CDnVjpK1ftk/vE8nV3L9fO0vr769dQfbGGq9ZzRhYmatz/f5zivbP5yNv1NAY9XnpGACAdOz1zRX3X+Nvt4JC9sjGUkXqVZOqMSLnCNtPntk/7t9vvPXw5Bh6X2OkL9cfhz5rZv3YBSsfnEfarMoPACAd60yxeubea5H7NKjh86r9CvysQPm8tMN2bnfNqNIxAABPVgJAQr1OjX4/T/0eb8yFtvPnAsdhzVsF/7K6sZF3TkrHAACkY9mzVwCA4zajSscAAKRjr1MqBgDjq0wd7W236neOVdmz0pcCxyFmAmt72+BR+NH+SZPPw17SMQAA6dga8723zr1hmfb6LULiGPkAkI4BAEjH8r0e+75KCdjS+JW/tu+XtAjtFpliDHiarbGtQL95ChyHtXNblaO9SccAAKRjnV4x/33b3HudeJjIgRrJ1f7PP/kt+jO7aDFc4dU/BgBqxwAAeJt5gjK1Y/uFLZZGiz1anPbaT59O+8W48SuxtWsMAJ6SjgEA4MlKiDqp9pOF+S36K8rO2/f/fQr7lxH209beMQB4cjoGAACwLAVaJIwQbQB4djoGAAAAAAAAYN0xAF5eYEKVM9AZq3YMAEA6BkBCMrF+/XBPOAOdsdIxAADpGAAJNTtrM3qA689AZ6x0DABAOgZAfs1OO4CAa85AZ2zJdAwAgDmmqABU0C7R6WzabgwJZ+D62JNuvWM6BgCA2jEAz8M9sY4H1I4BACAdA+DVX+UCSMcAAKRj+dULNb0S7iQd1fzvBN+d65Wj6jsh/7uTjgEAlDRXmre/prVnteACqxknHIPe1mWOSv5Ryr9H7x+x8qhxtON7zP8ZXK9cr1yv8rleqR0DAFA7RlWvafVzXHt/XOn4q+bBdcL1yvXKk5UAAMzJM92EWXx+zUh+bUD+/D7vT9VlKfXvbOURrleuV2RwvZKOAQAUNZ/v3HJmuu3+3ZlTt0agfX6Pn2PuctvHz/WK+3K9cr2SjgEAAAAAAADFzN6R3vZHe3ew27YORGH4DDHLbu77P2Q3WQ40FygCI0xpj0xJjST8H9A2qugTZ3cwZqiFnDoHAACwdwwAAODKXLfW5JoXWoocci4NAACmYwAAALDVjW3RvD7n3LOxTmghp8jZBgAAeF2guotlvoi5FG/mNDaXAwCAu7OXXcjVianG0/rmF0Vz2q2ONbm2C4mcA+djAADA325CbZkpY95/x1iT80u2pjdm9/WHAAAArsTfH0s1LW+VMY/ht40ipypjD6b88vUvCtkNAABAHWvdrXKwVW8a2zhos+J26qIAAAC8no3ND8ia5FXO7GysY8przscAAAD87RLlkqIcbNWlztcO2kyd+w3IUiYAAMAxsA9t7oWH5dj5Hr6ZqdPKvPjPCAAAdaxNvnJ82zfnmFYyXVdSfgAAoI51166Ce9WjmtzrmDrHtJpduj9lMh8DAIA6doCIuthdj+3byEwAAIA6Nr4salSrY2vxcrHtVWvysz9lKk80I2M+BgAA2pEvdp/rdfuPmVKZn/0idaIOBQAA4IPTJ0r1Ute5WI5bW6pn6+N6OZWjHJ54kXM5gyQpD83ZDgAA+GjcFa512vJ6bBYbc2xw0qu96BCWawpUms4CAADA9c+EXCOuUMW0leV+J7IORm2zOT2bzxm98vic7QAAgI9OuQg9xMxYq41K2CPMV+dY96/likck5Yo+ZtqP6cQAAADTMX+0se8Nz3+w8aRtmo+lCrM5tuf7sR/LmQcAAHWsPa5C8r45DVtUjMdaTUNdMYuvWa4Y5di3NmB5umdXmgAAALbxw1MfTS4e3ev9KVnxO4wm5VSHsj56fi+aTedIUvYJNpUz/g1I2zXnwgAAYCu/y0cb+KN4DynZ3qOvNAEAAJy6jnkMplcuhULyvlK9Fl9iunj/8nFoEZKy2btjtttRZnbOTz3tTDkAAKDQdCh3H5Q+7xb4P+wHZ2tQAAAA7Vkzi/j7KUfuLwPGORqK+BbbqrqTuU9JMqVuzexUOQAAoOA/EuqhCXm/z/IYtAEAAK+fR7mNK/bpY3Qf9o0BAMDescO4CwAAgOnYYfzJ8ysBAADQDhhYub4JjQEAAKDpXwgVKGwAAIA6pkV/iXhy+epVS0TUc7Y6JzUjBQAAwHTM9U0MLwEAAOAvb8W65YWQFN5fO8dWAAAArOlX8VgSmtX1uvDYv3elAAAAOOjitZB3Ba8TAgAAoI5paeGDI/VDz4S0qDfOiaJzjXPS9LacX9Aj504AAGA65uM2BgAAAO/HWk/vx7i7LRpZWl3JipxuPJard46lnjOlaqYCOVcAAADTseiDn3Q6to4BAAD4eEhVKdYvbZ+ctPe2NOXW+Y+pRg4AANiTPzvXohQ80BIAAGA71wZL/XHlfM6EVMW0ATkAAOD4OrY0heT1nq8Ytagu57uYaWNpk20MAACAgy5CXnw3AAAA+MpN+F4OtYqcGGZElZPGcAwAANxaG5WsUCGiaFGj214sHEvaGAAAuLU2u69+WbEg9CkihqUuVuQkbQwAANyZj3pUi683Qp2o21iXUy0qpYw2BgAAbsunTnFdVOtzXPHWtrEP/ZKt3kCWekh9CAAA4Dr8WY8KSfJ+UbxsY0Wv876J+Ts5aYzGAADA7RT769suh7YuiienX0SV08/HZHUZYzZ2DwAAUMeKQrZoqMgJySVFP2KrC9modHnIpc+/eh8CAAC4Fi+24v8Rk2WsL3bR/+e8ePwBAAC4PFOpTRSoI3P+0x+/VWpybRNaTpfTpFO9HwAAsI2rtGjCgTm/BQAAcB+mW2vy7bOfk+U0STrZzwUAAOY1ATgnAADTMfrmcracLuEs7wcAADAdAwAAuLD/AQPLUxmjjeldAAAAAElFTkSuQmCC";
  const SCALE = 1; // CSS pixels per game unit: the real game's own 1x size.
  const FRAME_MS = 1000 / 60;
  const HEIGHT = 150; // Game canvas height.
  const GROUND_LINE = 132.5; // Where the horizon's line sits, in game units.
  const PLAY_X = 50; // The game's own start position for the T-Rex.
  const SCORE_COEFFICIENT = 0.025;
  const ACHIEVEMENT_DISTANCE = 100;
  const HIGH_SCORE_KEYS = {
    dino: "tty-dino-high-score",
    flappy: "tty-flappy-high-score",
    shooter: "tty-shooter-high-score",
  };
  const LEVEL_KEY = "tty-level";
  const GAME_KEY = "tty-game";
  const LOOK_KEY = "tty-look";
  const VIEW_KEY = "tty-view";

  const GAME = {
    speed: 6,
    acceleration: 0.001,
    maxSpeed: 13,
    gapCoefficient: 0.6,
    maxGapCoefficient: 1.5,
    maxObstacleLength: 3,
    maxObstacleDuplication: 2,
    clearTime: 3000,
    cloudFrequency: 0.5,
    maxClouds: 6,
  };
  const TREX = {
    spriteX: 1678,
    width: 44,
    height: 47,
    widthDuck: 59,
    // The head, for nodding: the rows above his neck, right of the back of
    // his neck, so the back stays joined when the head dips.
    headRows: 17,
    headX: 20,
    groundY: 93,
    gravity: 0.6,
    initialJumpVelocity: -10,
    minJumpHeight: 30,
    maxJumpHeight: 30,
    dropVelocity: -5,
    speedDropCoefficient: 3,
    running: [[22, 0, 17, 16], [1, 18, 30, 9], [10, 35, 14, 8], [1, 24, 29, 5], [5, 30, 21, 4], [9, 34, 15, 4]],
    ducking: [[1, 18, 55, 25]],
  };
  const ANIM = {
    waiting: { frames: [44, 0], ms: 1000 / 3 },
    running: { frames: [88, 132], ms: 1000 / 12 },
    jumping: { frames: [0], ms: FRAME_MS },
    ducking: { frames: [264, 323], ms: 1000 / 8 },
    crashed: { frames: [220], ms: FRAME_MS },
  };
  const OBSTACLES = [
    {
      type: "cactusSmall",
      spriteX: 446,
      width: 17,
      height: 35,
      yPos: [105],
      multipleSpeed: 4,
      minGap: 120,
      minSpeed: 0,
      boxes: [[0, 7, 5, 27], [4, 0, 6, 34], [10, 4, 7, 14]],
    },
    {
      type: "cactusLarge",
      spriteX: 652,
      width: 25,
      height: 50,
      yPos: [90],
      multipleSpeed: 7,
      minGap: 120,
      minSpeed: 0,
      boxes: [[0, 12, 7, 38], [8, 0, 7, 49], [13, 10, 10, 38]],
    },
    {
      type: "pterodactyl",
      spriteX: 260,
      width: 46,
      height: 40,
      yPos: [100, 75, 50],
      multipleSpeed: 999,
      minGap: 150,
      minSpeed: 8.5,
      numFrames: 2,
      frameRate: 1000 / 6,
      speedOffset: 0.8,
      boxes: [[15, 15, 16, 5], [18, 21, 24, 6], [2, 14, 4, 3], [6, 10, 4, 7], [10, 8, 6, 9]],
    },
  ];
  const CLOUD = { spriteX: 166, width: 46, height: 14, minGap: 100, maxGap: 400 };
  // The 2x horizon crops at x 4 or x 604, a quirk of the real game kept as-is.
  const HORIZON = { spriteX: 4, spriteY: 104, width: 600, height: 12, yPos: 127, bumpThreshold: 0.5 };
  const GAME_OVER = { textX: 1294, textY: 28, textWidth: 191, textHeight: 11, restartX: 506, restartY: 130, restartWidth: 36, restartHeight: 32 };

  // Where the T-Rex's nose sits relative to his x; the nose rides the playhead.
  const TREX_FRONT = 38;

  const randomNum = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;

  const readHighScore = (key) => {
    try {
      return Number(localStorage.getItem(key)) || 0;
    } catch {
      return 0;
    }
  };

  const saveHighScore = (key, score) => {
    try {
      localStorage.setItem(key, String(score));
    } catch {
      // Storage unavailable; the high score just won't survive a restart.
    }
  };

  // The sheet is grey art with white outlines and eyes. Recolor it the way
  // Chrome's dark mode does: the grey takes the theme color and the white
  // takes the background, so outlines, eyes and the restart arrow survive.
  const sheet = new Image();
  let sheets = null;
  let colors = null;
  const tinted = (rgb, background) => {
    const canvas = document.createElement("canvas");
    canvas.width = sheet.naturalWidth;
    canvas.height = sheet.naturalHeight;
    const g = canvas.getContext("2d", { willReadFrequently: true });
    g.drawImage(sheet, 0, 0);
    const image = g.getImageData(0, 0, canvas.width, canvas.height);
    const px = image.data;
    for (let i = 0; i < px.length; i += 4) {
      if (!px[i + 3]) continue;
      const lum = (0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2]) / 255;
      const k = Math.min(1, Math.max(0, (lum - 0.33) / 0.62)); // 0 = sprite grey, 1 = white.
      for (let c = 0; c < 3; c++) px[i + c] = rgb[c] + (background[c] - rgb[c]) * k;
    }
    g.putImageData(image, 0, 0);
    return canvas;
  };
  // Clouds are a single pale grey outline, which the mapping above would fade
  // into the background. They get a flat grey of their own instead.
  // Every sprite canvas is made with willReadFrequently, which keeps it in
  // memory rather than on the GPU: a GPU reset (heavy pages like Spotify's
  // lyrics view can cause one) wipes GPU canvases, and the game would go
  // blank until a reload. The game's own canvas is redrawn every frame anyway.
  const silhouette = (color) => {
    const canvas = document.createElement("canvas");
    canvas.width = sheet.naturalWidth;
    canvas.height = sheet.naturalHeight;
    const g = canvas.getContext("2d", { willReadFrequently: true });
    g.drawImage(sheet, 0, 0);
    g.globalCompositeOperation = "source-in";
    g.fillStyle = color;
    g.fillRect(0, 0, canvas.width, canvas.height);
    return canvas;
  };
  // Colors come from the current look, and the background from the pane
  // itself, so sprite outlines match whatever Spotify paints behind them.
  const paneBackground = () => {
    for (let node = document.querySelector(":is([data-testid=now-playing-bar])"); node; node = node.parentElement) {
      const [r, g, b, a = 1] = (getComputedStyle(node).backgroundColor.match(/[\d.]+/g) ?? []).map(Number);
      if (a > 0.5) return [r, g, b];
    }
    return null;
  };
  const buildSprites = () => {
      const css = getComputedStyle(document.querySelector(".tty-player") ?? root);
      const rgb = (name, fallback) => (css.getPropertyValue(name).trim() || fallback).split(",").map(Number);
      const text = rgb("--spice-rgb-text", "212,212,212");
      const accent = rgb("--spice-rgb-button", "95,215,95");
      const dim = rgb("--spice-rgb-subtext", "138,138,138");
      const background = paneBackground() ?? rgb("--spice-rgb-main", "12,12,12");
      const error = rgb("--spice-rgb-notification-error", "215,95,95");
      colors = { text: `rgb(${text})`, dim: `rgb(${dim})`, accent: `rgb(${accent})`, error: `rgb(${error})`, background: `rgb(${background})` };
      sheets = {
        text: tinted(text, background),
        accent: tinted(accent, background),
        dim: tinted(dim, background),
        cloud: silhouette(`rgba(${dim}, 0.8)`),
      };
      birdSprites = { up: pixelSprite(BIRD.up), down: pixelSprite(BIRD.down) };
      shooterSprites = {
        ship: pixelSprite(SHIP),
        aliens: ALIENS.map((alien) => pixelSprite(alien.rows)),
        steps: ALIENS.map((alien) => pixelSprite([...alien.rows.slice(0, -alien.step.length), ...alien.step])),
      };
  };
  sheet.src = SPRITE_SRC;
  sheet.decode().then(buildSprites).catch(() => {});

  const game = {
    kind: "dino",
    manual: false,
    look: "terminal",
    view: "games",
    level: "medium",
    autoLevel: "medium",
    fraction: 0,
    reseedAt: Infinity,
    analysis: null,
    beatPlan: null,
    beatNext: -1,
    lastSongTime: 0,
    crashed: false,
    pauseSeen: false,
    speed: GAME.speed,
    time: 0,
    distance: 0,
    highScore: readHighScore(HIGH_SCORE_KEYS.dino),
    flashFrom: -Infinity,
    width: 0,
    height: 0,
    track: null,
    obstacles: [],
    history: [],
    clouds: [],
    horizonX: 0,
    horizonSrc: [],
    trex: {
      x: 0,
      y: TREX.groundY,
      velocity: 0,
      jumping: false,
      reachedMinHeight: false,
      speedDrop: false,
      ducking: false,
      status: "waiting",
      frame: 1,
      timer: 0,
      blinkAt: 0,
    },
  };
  const keys = { duck: false };

  // Difficulty. Medium is each game's baseline; for the dino that's the real
  // game's own numbers. In play mode you pick the level; on auto it follows
  // the song (see loadSong).
  const LEVELS = {
    dino: {
      easy: { beatSpeed: 6.5, beatSpacing: 1.6, speed: 5, maxSpeed: 9, gapCoefficient: 0.9, pterodactylSpeed: Infinity },
      medium: { beatSpeed: 8, beatSpacing: 1.0, speed: 6, maxSpeed: 13, gapCoefficient: 0.6, pterodactylSpeed: 8.5 },
      hard: { beatSpeed: 9.5, beatSpacing: 0.72, speed: 7.5, maxSpeed: 15, gapCoefficient: 0.45, pterodactylSpeed: 7.5 },
    },
    flappy: {
      easy: { gap: 112, speed: 1.7, spacing: 270 },
      medium: { gap: 92, speed: 2, spacing: 230 },
      hard: { gap: 76, speed: 2.5, spacing: 200 },
    },
    // Harder means more, faster enemies that weave more, and a gun with a few
    // fewer shots in the air at once. Every alien goes down in one hit.
    shooter: {
      easy: { enemySpeed: 1.3, spawnEvery: 1500, tanks: false, sway: 0.7, fireMs: 220, maxBullets: 7 },
      medium: { enemySpeed: 1.8, spawnEvery: 1050, tanks: true, sway: 1, fireMs: 250, maxBullets: 6 },
      hard: { enemySpeed: 2.4, spawnEvery: 720, tanks: true, sway: 1.35, fireMs: 280, maxBullets: 5 },
    },
  };
  const level = () => (game.manual ? game.level : game.autoLevel);
  const tune = (kind) => LEVELS[kind][level()];

  const setStatus = (status) => {
    const t = game.trex;
    if (t.status === status) return;
    t.status = status;
    t.frame = 0;
    t.timer = 0;
  };

  const resetRun = () => {
    game.speed = tune("dino").speed;
    game.time = 0;
    game.distance = 0;
    game.obstacles = [];
    game.history = [];
    game.beatNext = -1;
    resetFlyby();
    Object.assign(game.trex, { y: TREX.groundY, velocity: 0, jumping: false, speedDrop: false, ducking: false });
    if (game.trex.status !== "waiting") setStatus("running");
  };

  const randomHorizon = () => HORIZON.spriteX + (Math.random() > HORIZON.bumpThreshold ? HORIZON.width : 0);

  // Clouds stay in the game's sky band; flappy's taller sky gets them all the
  // way up.
  const cloudY = () => {
    const top = FLAPPY.ceiling / SCALE - ground.offsetY;
    return top + Math.random() * Math.max(0, GROUND_LINE - 40 / SCALE - top);
  };

  const addCloud = () => {
    game.clouds.push({ x: game.width, y: cloudY(), gap: randomNum(CLOUD.minGap, CLOUD.maxGap) });
  };

  // Clouds drift one unit per frame regardless of speed, as in the game, at the
  // game's density (six per 600 units) across however wide the pane is.
  const updateClouds = (dt) => {
    for (const cloud of game.clouds) cloud.x -= dt / FRAME_MS;
    game.clouds = game.clouds.filter((cloud) => cloud.x + CLOUD.width > 0);
    const last = game.clouds.at(-1);
    if (!last) addCloud();
    else if (game.clouds.length < (GAME.maxClouds * game.width) / 600 && game.width - last.x > last.gap && GAME.cloudFrequency > Math.random()) addCloud();
  };

  // Grouped cacti stretch the middle hitbox and push the last one right.
  const hitboxes = (type, size) => {
    const boxes = type.boxes.map((box) => [...box]);
    if (size > 1) {
      const width = type.width * size;
      boxes[1][2] = width - boxes[0][2] - boxes[2][2];
      boxes[2][0] = width - boxes[2][2];
    }
    return boxes;
  };

  const addObstacle = () => {
    for (let attempt = 0; attempt < 20; attempt++) {
      const type = OBSTACLES[randomNum(0, OBSTACLES.length - 1)];
      // No more than two of a kind in a row, and pterodactyls only at speed.
      let repeats = 0;
      for (const past of game.history) repeats = past === type.type ? repeats + 1 : 0;
      const minSpeed = type.type === "pterodactyl" ? tune("dino").pterodactylSpeed : type.minSpeed;
      if (repeats >= GAME.maxObstacleDuplication || game.speed < minSpeed) continue;

      let size = randomNum(1, GAME.maxObstacleLength);
      if (size > 1 && type.multipleSpeed > game.speed) size = 1;
      const width = type.width * size;
      const boxes = hitboxes(type, size);
      const minGap = Math.round(width * game.speed + type.minGap * tune("dino").gapCoefficient);
      game.obstacles.push({
        type,
        size,
        width,
        boxes,
        x: game.width + type.width,
        y: type.yPos[randomNum(0, type.yPos.length - 1)],
        speedOffset: type.speedOffset ? (Math.random() > 0.5 ? type.speedOffset : -type.speedOffset) : 0,
        gap: randomNum(minGap, Math.round(minGap * GAME.maxGapCoefficient)),
        frame: 0,
        timer: 0,
        followed: false,
        hit: false,
      });
      game.history.unshift(type.type);
      game.history.length = Math.min(game.history.length, GAME.maxObstacleDuplication);
      return;
    }
  };

  const updateObstacles = (dt, spawn = true) => {
    for (const o of game.obstacles) {
      if (o.beat === undefined) o.x -= ((game.speed + o.speedOffset) * dt) / FRAME_MS;
      if (o.type.numFrames && music.flap >= 0) {
        o.frame = music.flap;
      } else if (o.type.numFrames) {
        o.timer += dt;
        if (o.timer >= o.type.frameRate) {
          o.frame = (o.frame + 1) % o.type.numFrames;
          o.timer = 0;
        }
      }
    }
    game.obstacles = game.obstacles.filter((o) => o.x + o.width > 0);
    if (!spawn) return;
    const last = game.obstacles.at(-1);
    if (!last) {
      addObstacle();
    } else if (!last.followed && last.x + last.width + last.gap < game.width) {
      addObstacle();
      last.followed = true;
    }
  };

  const overlaps = (ax, ay, aw, ah, bx, by, bw, bh) => ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by;

  // The game's check: outer boxes inset by 1, then the detailed hitboxes.
  const collides = (o) => {
    const t = game.trex;
    const tx = t.x + 1;
    const ty = t.y + 1;
    const ox = o.x + 1;
    const oy = o.y + 1;
    if (!overlaps(tx, ty, TREX.width - 2, TREX.height - 2, ox, oy, o.width - 2, o.type.height - 2)) return false;
    return (t.ducking ? TREX.ducking : TREX.running).some(([bx, by, bw, bh]) =>
      o.boxes.some(([cx, cy, cw, ch]) => overlaps(tx + bx, ty + by, bw, bh, ox + cx, oy + cy, cw, ch)),
    );
  };

  const startJump = () => {
    const t = game.trex;
    if (t.jumping || t.ducking) return;
    t.velocity = TREX.initialJumpVelocity - game.speed / 10;
    t.jumping = true;
    t.reachedMinHeight = false;
    t.speedDrop = false;
    setStatus("jumping");
  };

  const endJump = () => {
    const t = game.trex;
    if (t.reachedMinHeight && t.velocity < TREX.dropVelocity) t.velocity = TREX.dropVelocity;
  };

  const duck = (on) => {
    const t = game.trex;
    if (on === t.ducking || t.jumping) return;
    t.ducking = on;
    setStatus(on ? "ducking" : "running");
  };

  // Frames a held jump needs to lift his feet `height` units off the ground.
  const framesToHeight = (height) => {
    const v = -TREX.initialJumpVelocity + game.speed / 10;
    return (v - Math.sqrt(Math.max(0, v * v - 2 * TREX.gravity * height))) / TREX.gravity;
  };

  // Jumps cacti and low pterodactyls as late as is safe (a short hop for the
  // close-together ones), and ducks the ones at head height.
  const autopilot = () => {
    const t = game.trex;
    const next = game.obstacles.find((o) => o.x + o.width > t.x);
    if (!next || next.y <= 50) {
      duck(false);
      return;
    }
    const speed = game.speed + next.speedOffset;
    const gap = next.x - (t.x + TREX_FRONT);
    if (next.y === 75) {
      duck(gap < speed * 6);
      return;
    }
    duck(false);
    // A short hop, like tapping Up in the real game: let go right away, and
    // once the cactus is behind him, press Down to drop back fast.
    if (t.jumping && t.hop) {
      endJump();
      const over = game.obstacles.some((o) => o.x < t.x + TREX.width && o.x + o.width > t.x);
      if (!over && t.velocity > 0) t.speedDrop = true;
    }
    const height = next.type.type === "pterodactyl" ? 34 : next.type.height;
    if (!t.jumping && gap > -20 && gap <= speed * (framesToHeight(height) + 1.5)) {
      t.hop = Boolean(next.hop);
      startJump();
    }
  };

  const updateTrex = (dt) => {
    const t = game.trex;
    if (t.jumping) {
      const frames = dt / FRAME_MS;
      t.y += t.velocity * (t.speedDrop ? TREX.speedDropCoefficient : 1) * frames;
      t.velocity += TREX.gravity * frames;
      if (t.y < TREX.groundY - TREX.minJumpHeight || t.speedDrop) t.reachedMinHeight = true;
      // Held jumps top out: the game caps upward speed near the ceiling.
      if (t.y < TREX.maxJumpHeight || t.speedDrop) endJump();
      if (t.y > TREX.groundY) {
        Object.assign(t, { y: TREX.groundY, velocity: 0, jumping: false, speedDrop: false });
        setStatus("running");
        // Dropped out of a jump with Down held: land in a duck.
        if (keys.duck && game.manual) duck(true);
      }
    } else if (t.status === "waiting") {
      setStatus("running");
    }
    t.timer += dt;
    const anim = ANIM[t.status];
    if (t.timer >= anim.ms) {
      t.frame = (t.frame + 1) % anim.frames.length;
      t.timer = 0;
    }
  };

  // Paused: stand still and blink now and then, like the game before you start.
  const idle = (now) => {
    const t = game.trex;
    if (t.jumping) return; // Hang in the air until the music comes back.
    if (t.status !== "waiting") {
      setStatus("waiting");
      t.ducking = false;
      t.blinkAt = now + Math.ceil(Math.random() * 7000);
    }
    if (now >= t.blinkAt + ANIM.waiting.ms) t.blinkAt = now + Math.ceil(Math.random() * 7000);
    t.frame = now >= t.blinkAt ? 0 : 1;
  };

  const score = () => Math.round(game.distance * SCORE_COEFFICIENT);

  const crash = () => {
    game.crashed = true;
    game.pauseSeen = false;
    game.trex.ducking = false;
    setStatus("crashed");
    if (score() > game.highScore) {
      game.highScore = score();
      saveHighScore(HIGH_SCORE_KEYS.dino, game.highScore);
    }
    player.pause?.();
  };

  const restart = () => {
    game.crashed = false;
    if (game.kind === "flappy") {
      resetFlappy();
      flap();
    } else if (game.kind === "shooter") {
      resetShooter();
    } else {
      resetRun();
      setStatus("running");
    }
    if (state().isPaused) player.resume?.();
  };

  const scrollGround = (distance) => {
    game.horizonX -= distance;
    while (game.horizonX <= -HORIZON.width) {
      game.horizonX += HORIZON.width;
      game.horizonSrc.shift();
      game.horizonSrc.push(randomHorizon());
    }
  };

  const step = (dt, now) => {
    game.time += dt;
    const onBeat = Boolean(game.analysis);
    game.speed = onBeat ? tune("dino").beatSpeed : Math.min(tune("dino").maxSpeed, game.speed + (GAME.acceleration * dt) / FRAME_MS);
    scrollGround((game.speed * dt) / FRAME_MS);
    updateClouds(dt);
    updateFlyby(dt);
    if (onBeat) {
      spawnOnBeats(game.lastSongTime);
      updateObstacles(dt, false);
    } else if (game.time > GAME.clearTime) {
      updateObstacles(dt);
    }
    if (!game.manual) autopilot();
    updateTrex(dt);

    for (const o of game.obstacles) {
      if (o.hit || !collides(o)) continue;
      o.hit = true;
      if (game.manual) {
        crash();
        return;
      }
    }

    if (game.manual) {
      const before = score();
      game.distance += (game.speed * dt) / FRAME_MS;
      if (Math.floor(score() / ACHIEVEMENT_DISTANCE) > Math.floor(before / ACHIEVEMENT_DISTANCE)) game.flashFrom = now;
    }
  };

  // ---- Flappy mode ------------------------------------------------------------
  //
  // An original bird and pipes in the same black and white pixel style
  // (Flappy Bird's own art isn't open source). The player pane grows taller
  // for it. On auto the bird rides the song's playhead and flies itself; on
  // play, Up flaps and hitting a pipe or the ground pauses the song, like the
  // dino. Geometry is in CSS pixels.

  const BIRD = {
    up: [
      "..................",
      ".....#######......",
      "...###########....",
      "..########oooo#...",
      "##########oo#o#...",
      "##########oooo##..",
      "####oooo##########",
      ".##oo##oo######ooo",
      ".#oo#####o########",
      "..#############...",
      "...###########....",
      ".....#######......",
      "..................",
    ],
    down: [
      "..................",
      ".....#######......",
      "...###########....",
      "..########oooo#...",
      "##########oo#o#...",
      "##oo#####ooooo##..",
      "###oo##oo#########",
      ".###oooo#######ooo",
      ".#################",
      "..#############...",
      "...###########....",
      ".....#######......",
      "..................",
    ],
  };
  const BIRD_W = BIRD.up[0].length;
  const BIRD_H = BIRD.up.length;
  // Tuned for the ~200px-tall arena flappy gets: a flap lifts the bird about
  // 36px and gaps are ~3.5 birds tall, close to the original's proportions.
  const BIRD_SCALE = 2;
  const FLAPPY = {
    gravity: 0.18, // px per frame, squared
    flap: -3.6, // px per frame
    maxFall: 4.4,
    pipeWidth: 44,
    capWidth: 52,
    capHeight: 12,
    pipeTop: 8, // just under the pane's top border
    ceiling: 10,
    hitboxInset: 5,
    wingMs: 1000 / 9,
  };

  let birdSprites = null;

  // '#' is the sprite color, 'o' the background color, '.' clear. Drawn once
  // at one pixel per cell, then scaled up without smoothing to stay crisp.
  const pixelSprite = (rows) => {
    const canvas = document.createElement("canvas");
    canvas.width = rows[0].length;
    canvas.height = rows.length;
    const g = canvas.getContext("2d", { willReadFrequently: true });
    rows.forEach((row, y) => {
      [...row].forEach((cell, x) => {
        if (cell === ".") return;
        g.fillStyle = cell === "o" ? colors.background : colors.text;
        g.fillRect(x, y, 1, 1);
      });
    });
    return canvas;
  };

  const flappy = {
    started: false,
    y: 0,
    velocity: 0,
    pipes: [],
    score: 0,
    highScore: readHighScore(HIGH_SCORE_KEYS.flappy),
    wingUp: true,
    wingTimer: 0,
    plan: null,
    beatNext: -1,
    note: -1,
  };

  // The play area: from the pane's top border down to the ground line, across
  // the width of the ground. Pipes enter from the pane's far right edge, so
  // the autopilot sees them coming even late in a song.
  const arena = () => {
    const left = ground.left * SCALE;
    const right = ground.right * SCALE;
    const birdW = BIRD_W * BIRD_SCALE;
    const birdH = BIRD_H * BIRD_SCALE;
    // On auto the bird rides the playhead; on play it holds a spot near the
    // left, like the original.
    const birdX = game.manual
      ? left + (right - left) * 0.28
      : Math.max(left, Math.min(right - birdW, left + (right - left) * game.fraction - birdW / 2));
    return { left, right, spawn: game.width * SCALE, floor: (ground.offsetY + GROUND_LINE) * SCALE, birdX, birdW, birdH };
  };

  const resetFlappy = () => {
    const a = arena();
    Object.assign(flappy, { started: false, y: (FLAPPY.ceiling + a.floor - a.birdH) / 2, velocity: 0, pipes: [], score: 0, beatNext: -1, note: -1 });
  };

  const flap = () => {
    flappy.started = true;
    flappy.velocity = FLAPPY.flap;
  };

  // A crash in play mode: keep the high score and pause the song.
  const crashGame = (run, key) => {
    game.crashed = true;
    game.pauseSeen = false;
    if (run.score > run.highScore) {
      run.highScore = run.score;
      saveHighScore(key, run.highScore);
    }
    player.pause?.();
  };

  const crashFlappy = () => crashGame(flappy, HIGH_SCORE_KEYS.flappy);

  // With the song's analysis, the beat is the flap rhythm: its tempo, halved
  // or doubled into a comfortable 0.45 to 0.9s, and gravity set so one flap
  // per beat holds the bird level (a flap climbs and falls back in 2 * flap
  // / gravity frames). Without analysis, the game's own gravity.
  const flapBeat = () => {
    if (!game.analysis?.tempo) return null;
    let beat = 60 / game.analysis.tempo;
    while (beat < 0.45) beat *= 2;
    while (beat > 0.9) beat /= 2;
    return beat;
  };
  const flappyGravity = () => {
    const beat = flapBeat();
    return beat ? Math.min(0.3, Math.max(0.12, (-2 * FLAPPY.flap) / (beat * 60))) : FLAPPY.gravity;
  };

  // Aims for a bit below the middle of the next gap and flaps whenever the
  // bird sinks past it, the way a steady player taps. With gravity set by the
  // song, that comes out to about one flap a beat.
  const flappyAutopilot = (a) => {
    const next = flappy.pipes.find((pipe) => pipe.x + FLAPPY.capWidth > a.birdX);
    const target = next ? next.gapTop + tune("flappy").gap / 2 - a.birdH / 2 + 10 : (FLAPPY.ceiling + a.floor - a.birdH) / 2;
    if (flappy.y > target && flappy.velocity >= 0) flap();
  };

  // With the song's analysis, pipes come on the beat: each one reaches the bird
  // on a beat, about the level's spacing apart, placed from the song's clock
  // like the dino's cacti. Their gaps follow the tune, stepping up when the
  // melody climbs and down when it falls.
  const pipeX = (a, beat, t, speed) => a.birdX + a.birdW / 2 - FLAPPY.capWidth / 2 + (beat - t) * speed * 60;

  // How far a pipe's gap may move from the last one's, given the open air
  // between them. Climbing: flapping twice a beat lifts the bird about 100px
  // a second at any tempo, so gaps climb at most 80. Dropping: a bird that
  // just flapped first goes up and back down (2 * flap / gravity frames),
  // then falls under gravity up to its top speed; drops get that plus 20px of
  // slack. Auto can always make it, and play never asks more than a steady
  // player can do.
  const reachable = (top, prev, seconds, min, max) => {
    if (prev === undefined) return top;
    const free = Math.max(0.2, seconds);
    const g = flappyGravity();
    const falling = Math.max(0, free * 60 - (-2 * FLAPPY.flap) / g);
    const climb = 80 * free;
    const drop = 20 + Math.min(-FLAPPY.flap * falling + 0.5 * g * falling * falling, FLAPPY.maxFall * falling);
    return Math.max(min, Math.min(max, prev + drop, Math.max(prev - climb, top)));
  };

  const melodyGap = (an, beat, gap, a, speed) => {
    const min = FLAPPY.ceiling + 10;
    const max = a.floor - 10 - gap;
    const pitches = an.segments[indexAt(an.segments, beat)].pitches ?? [];
    const note = pitches.length ? pitches.indexOf(Math.max(...pitches)) : randomNum(0, 11);
    // Semitones up or down the short way round, -6 to 5.
    const step = flappy.note < 0 ? 0 : ((((note - flappy.note) % 12) + 18) % 12) - 6;
    flappy.note = note;
    const prev = flappy.pipes.at(-1);
    const last = prev?.gapTop ?? (min + max) / 2;
    const next = last - (step * (max - min)) / 10 + ((min + max) / 2 - last) * 0.2 + (Math.random() - 0.5) * (max - min) * 0.12;
    const free = prev ? beat - prev.beat - FLAPPY.capWidth / (speed * 60) : 1;
    return reachable(Math.max(min, Math.min(max, next)), prev?.gapTop, free, min, max);
  };

  const beatPipes = (a, gap, speed, spacing) => {
    const an = game.analysis;
    const t = game.lastSongTime;
    const target = spacing / (speed * 60) / (60 / (an.tempo || 120));
    const every = [1, 2, 3, 4, 6, 8].find((n) => n >= target * 0.85) ?? 8;
    if (flappy.plan?.analysis !== an || flappy.plan.every !== every) {
      // Every nth beat from the first bar, none skipped: quiet parts and chill
      // songs keep their pipes.
      const phase = Math.max(0, an.beats.findIndex((b) => b.t >= (an.bars[0] ?? 0) - 0.05));
      flappy.plan = { analysis: an, every, times: an.beats.filter((b, i) => i >= phase && (i - phase) % every === 0).map((b) => b.t) };
      flappy.beatNext = -1;
    }
    const times = flappy.plan.times;
    // New song, seek or level: start the pipes over from here.
    if (flappy.beatNext < 0) {
      flappy.pipes = [];
      flappy.beatNext = 0;
      while (flappy.beatNext < times.length && times[flappy.beatNext] < t) flappy.beatNext++;
    }
    for (const pipe of flappy.pipes) pipe.x = pipeX(a, pipe.beat, t, speed);
    while (flappy.beatNext < times.length) {
      const beat = times[flappy.beatNext];
      const x = pipeX(a, beat, t, speed);
      if (x > a.spawn) break;
      flappy.beatNext++;
      if (x < a.right) continue; // Would pop in on screen.
      flappy.pipes.push({ x, beat, gapTop: melodyGap(an, beat, gap, a, speed), scored: false, hit: false });
    }
  };

  const flappyStep = (dt, now) => {
    const frames = dt / FRAME_MS;
    const a = arena();
    // The sky and ground keep moving at the pipes' pace.
    updateClouds(dt);
    const { gap, speed, spacing } = tune("flappy");
    scrollGround((speed / SCALE) * frames);
    // Wings beat four times a beat with the song, else on their own clock.
    if (music.beat >= 0) {
      flappy.wingUp = Math.floor(music.phase * 4) % 2 === 0;
    } else {
      flappy.wingTimer += dt;
      if (flappy.wingTimer >= FLAPPY.wingMs) {
        flappy.wingUp = !flappy.wingUp;
        flappy.wingTimer = 0;
      }
    }
    // Busy songs blow gusts of wind past.
    updateFlyby(dt, speed * 3.5);
    if (!flappy.started) {
      if (!game.manual) {
        flap();
      } else {
        // Hover until the first flap, like the original's get-ready screen.
        flappy.y = (FLAPPY.ceiling + a.floor - a.birdH) / 2 + Math.sin(now / 220) * 3;
        return;
      }
    }

    if (game.analysis) beatPipes(a, gap, speed, spacing);
    else for (const pipe of flappy.pipes) pipe.x -= speed * frames;
    flappy.pipes = flappy.pipes.filter((pipe) => pipe.x + FLAPPY.capWidth > a.left);
    const last = flappy.pipes.at(-1);
    if (!game.analysis && (!last || last.x < a.spawn - spacing)) {
      const min = FLAPPY.ceiling + 10;
      const max = a.floor - 10 - gap;
      const free = (spacing - FLAPPY.capWidth) / (speed * 60);
      const top = reachable(min + Math.random() * Math.max(0, max - min), last?.gapTop, free, min, max);
      flappy.pipes.push({ x: a.spawn, gapTop: top, scored: false, hit: false });
    }

    if (!game.manual) flappyAutopilot(a);
    flappy.velocity = Math.min(FLAPPY.maxFall, flappy.velocity + flappyGravity() * frames);
    flappy.y = Math.max(FLAPPY.ceiling, flappy.y + flappy.velocity * frames);

    // The hitbox is the bird inset a few pixels, so grazing a pipe isn't a crash.
    const bx = a.birdX + FLAPPY.hitboxInset;
    const by = flappy.y + FLAPPY.hitboxInset;
    const bw = a.birdW - FLAPPY.hitboxInset * 2;
    const bh = a.birdH - FLAPPY.hitboxInset * 2;
    for (const pipe of flappy.pipes) {
      if (!pipe.scored && pipe.x + FLAPPY.capWidth < a.birdX) {
        pipe.scored = true;
        flappy.score++;
      }
      const inColumn = bx < pipe.x + FLAPPY.capWidth && bx + bw > pipe.x;
      if (!pipe.hit && inColumn && (by < pipe.gapTop || by + bh > pipe.gapTop + gap)) {
        if (game.manual) {
          crashFlappy();
          return;
        }
        pipe.hit = true;
      }
    }
    if (flappy.y + a.birdH - FLAPPY.hitboxInset >= a.floor) {
      if (game.manual) {
        crashFlappy();
      } else {
        flappy.y = a.floor - a.birdH;
        flappy.velocity = 0;
      }
    }
  };

  const drawPipes = (ctx, dpr) => {
    const a = arena();
    const inset = (FLAPPY.capWidth - FLAPPY.pipeWidth) / 2;
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.beginPath();
    ctx.rect(a.left, 0, a.right - a.left, a.floor);
    ctx.clip();
    for (const pipe of flappy.pipes) {
      const top = pipe.gapTop;
      const bottom = pipe.gapTop + tune("flappy").gap;
      ctx.fillStyle = colors.text;
      ctx.fillRect(pipe.x + inset, FLAPPY.pipeTop, FLAPPY.pipeWidth, top - FLAPPY.pipeTop);
      ctx.fillRect(pipe.x, top - FLAPPY.capHeight, FLAPPY.capWidth, FLAPPY.capHeight);
      ctx.fillRect(pipe.x, bottom, FLAPPY.capWidth, FLAPPY.capHeight);
      ctx.fillRect(pipe.x + inset, bottom, FLAPPY.pipeWidth, a.floor - bottom);
      // Pixel-art shine and the seam under each cap, in the background color.
      ctx.fillStyle = colors.background;
      ctx.fillRect(pipe.x + inset + 8, FLAPPY.pipeTop, 4, top - FLAPPY.capHeight - FLAPPY.pipeTop);
      ctx.fillRect(pipe.x + inset + 8, bottom + FLAPPY.capHeight, 4, a.floor - bottom - FLAPPY.capHeight);
      ctx.fillRect(pipe.x + 6, top - FLAPPY.capHeight + 2, 4, FLAPPY.capHeight - 4);
      ctx.fillRect(pipe.x + 6, bottom + 2, 4, FLAPPY.capHeight - 4);
      ctx.fillRect(pipe.x + inset, top - FLAPPY.capHeight - 2, FLAPPY.pipeWidth, 2);
      ctx.fillRect(pipe.x + inset, bottom + FLAPPY.capHeight, FLAPPY.pipeWidth, 2);
    }
    ctx.restore();
  };

  const drawBird = (ctx, dpr) => {
    const a = arena();
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(flappy.wingUp ? birdSprites.up : birdSprites.down, Math.round(a.birdX), Math.round(flappy.y), a.birdW, a.birdH);
    ctx.restore();
  };

  // ---- Music: beats, loudness and notes from Spotify's audio analysis ---------
  //
  // Spotify still serves each song's analysis to the desktop client when asked
  // with its own app headers. It's pre-computed, but played back against the
  // song's position it follows the music closely: the dino nods on every beat,
  // pterodactyls flap in time, busy songs send speed streaks past, and his
  // course is timed so jumps land on the beat, Geometry Dash style.
  // Nothing here can hear the audio itself; Spotify decodes it where themes
  // can't reach.

  // note, when given, receives the reply's status, so a caller can tell "no analysis" from "try later".
  const fetchAnalysis = async (id, note) => {
    try {
      const P = S.Platform;
      const res = await fetch(`https://spclient.wg.spotify.com/audio-attributes/v1/audio-analysis/${id}?format=json`, {
        headers: {
          Authorization: `Bearer ${P.AuthorizationAPI?.getState?.()?.token?.accessToken}`,
          "Spotify-App-Version": P.version,
          "App-Platform": P.PlatformData?.app_platform ?? "OSX",
        },
      });
      if (note) note.status = res.status;
      if (!res.ok) return null;
      const a = await res.json();
      const segments = (a.segments ?? []).map((s) => ({ t: s.start, loud: s.loudness_max, pitches: s.pitches }));
      if (!segments.length || !a.beats?.length) return null;
      const sorted = segments.map((s) => s.loud).sort((p, q) => p - q);
      return {
        tempo: a.track?.tempo ?? 0,
        seconds: a.track?.duration ?? 0,
        loudness: a.track?.loudness ?? 0,
        beats: a.beats.map((b) => ({ t: b.start, d: b.duration, confidence: b.confidence })),
        bars: (a.bars ?? []).map((b) => b.start),
        sections: (a.sections ?? []).map((sec) => ({ t: sec.start, end: sec.start + sec.duration, loud: sec.loudness })),
        segments,
        // Anything well under the song's typical level counts as a quiet part.
        quiet: sorted[Math.floor(sorted.length / 2)] - 8,
      };
    } catch {
      return null;
    }
  };

  const tempoLevel = (bpm) => (bpm < 100 ? "easy" : bpm > 135 ? "hard" : "medium");

  // Index of the last item starting at or before t.
  const indexAt = (items, t) => {
    let lo = 0;
    let hi = items.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (items[mid].t <= t) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  };

  // energy: how loud the song is right now, 0 to 1. busy: how loud, fast and
  // dense it is, 0 to 1, eased so it swells rather than jumps. Calm songs sit
  // near 0 and loud, fast, packed ones reach 1. nod: how far
  // down the dino's head is, in pixels. flap: the wing frame for pterodactyls,
  // which beat twice a beat, or -1 to use the game's own timing.
  // beat and phase: which beat the song is on and how far through it (beat is
  // -1 without analysis or while paused); beatLen is its length in seconds.
  const music = { energy: 0.5, busy: 0, nod: 0, flap: -1, beat: -1, phase: 0, beatLen: 0.5 };
  const NOD = [4, 4, 3, 3, 2, 1, 1]; // Pixels down, by eighths of a beat.

  const updateMusic = (t, dt, playing) => {
    const a = game.analysis;
    music.nod = 0;
    music.flap = -1;
    music.beat = -1;
    if (!a) music.busy = 0;
    if (!a || !playing || reduceMotion) return;
    const seg = a.segments[indexAt(a.segments, t)];
    music.energy = Math.min(1, Math.max(0, (seg.loud + 30) / 28));
    const b = indexAt(a.beats, t);
    const beat = a.beats[b];
    const phase = (t - beat.t) / (beat.d || 0.5);
    if (phase >= 0) {
      music.beat = b;
      music.phase = Math.min(phase, 0.999);
      music.beatLen = beat.d || 0.5;
      music.nod = NOD[Math.floor(phase * 8)] ?? 0;
      music.flap = Math.floor(phase * 2) % 2;
    }
    // Sounds per second around now: busy songs change sound constantly.
    const sounds = (indexAt(a.segments, t + 1.5) - indexAt(a.segments, t - 1.5)) / 3;
    const fast = Math.min(1, Math.max(0, (a.tempo - 85) / 70));
    const dense = Math.min(1, Math.max(0, (sounds - 2.5) / 5));
    // Raw scores bunch up between 0.3 and 0.7 across real songs; spread them.
    const raw = music.energy * (0.3 + 0.7 * (fast + dense) / 2);
    const target = Math.min(1, Math.max(0, (raw - 0.3) / 0.38));
    music.busy += (target - music.busy) * Math.min(1, dt / 800);
  };

  // Which beats get an obstacle: about one per level's spacing, landing on
  // downbeats where it can, and none in the quiet parts.
  // The song's loud sections (a dB above its average section) double the
  // course: an obstacle on every beat instead of every other, as long as the
  // beat leaves room for a short hop (HOP_S). Faster songs keep the spacing.
  const HOP_S = 0.48;
  const planBeats = (a, lvl) => {
    const beatLen = 60 / (a.tempo || 120);
    const every = [1, 2, 4, 8].find((n) => n * beatLen >= LEVELS.dino[lvl].beatSpacing) ?? 8;
    const levels = (a.sections ?? []).map((sec) => sec.loud);
    const typical = levels.reduce((sum, v) => sum + v, 0) / Math.max(1, levels.length);
    const doubled = every > 1 && (every / 2) * beatLen >= HOP_S;
    const loud = (t) => doubled && (a.sections ?? []).some((sec) => t >= sec.t && t < sec.end && sec.loud > typical + 1);
    return beatTimes(a, every, (t) => (loud(t) ? every / 2 : every));
  };

  // Every nth beat from the first bar, skipping unsure beats and quiet parts.
  const beatTimes = (a, every, stepAt = () => every) => {
    const phase = Math.max(0, a.beats.findIndex((b) => b.t >= (a.bars[0] ?? 0) - 0.05));
    return a.beats
      .filter((b, i) => i >= phase && (i - phase) % stepAt(b.t) === 0 && b.confidence > 0.15 && a.segments[indexAt(a.segments, b.t)].loud > a.quiet)
      .map((b) => b.t);
  };

  // Places each obstacle so the dino takes off exactly on its beat: it jumps
  // when an obstacle is a jump's length away, so work back from there. Their
  // positions come from the song's clock every frame, so dropped frames or a
  // busy app can't pull the course off the beat.
  const beatX = (o, t) => game.trex.x + TREX_FRONT + o.lead + game.speed * 60 * (o.beat - t);

  const spawnOnBeats = (t) => {
    for (const o of game.obstacles) if (o.beat !== undefined) o.x = beatX(o, t);
    const lvl = level();
    if (game.beatPlan?.analysis !== game.analysis || game.beatPlan.level !== lvl) {
      game.beatPlan = { analysis: game.analysis, level: lvl, times: planBeats(game.analysis, lvl) };
      game.beatNext = -1;
    }
    const times = game.beatPlan.times;
    // New song, seek or level: start the course over from here.
    if (game.beatNext < 0) {
      game.obstacles = game.obstacles.filter((o) => o.beat === undefined);
      game.beatNext = 0;
      while (game.beatNext < times.length && times[game.beatNext] < t + 0.3) game.beatNext++;
    }
    const [small, large, pterodactyl] = OBSTACLES;
    const birdChance = { easy: 0, medium: 0.12, hard: 0.24 }[lvl] * (0.5 + music.busy);
    while (game.beatNext < times.length) {
      const beat = times[game.beatNext];
      // Too close to the one before or after for a full jump: a single small
      // cactus, which the dino clears with a short hop.
      const hop = beat - (times[game.beatNext - 1] ?? -Infinity) < 0.75 || (times[game.beatNext + 1] ?? Infinity) - beat < 0.75;
      const bird = !hop && Math.random() < birdChance;
      const type = bird ? pterodactyl : hop || Math.random() < 0.6 ? small : large;
      const size = !bird && !hop && lvl !== "easy" && Math.random() < 0.35 ? 2 : 1;
      // Birds fly low (jump them) or at head height (duck them), never overhead.
      const y = bird ? type.yPos[randomNum(0, 1)] : type.yPos[0];
      // When the dino reacts, it should be on the beat: low ones he jumps,
      // middle ones he ducks under from a little way off.
      const lead = !bird ? game.speed * (framesToHeight(type.height) + 1.5) : y === 100 ? game.speed * (framesToHeight(34) + 1.5) : game.speed * 6;
      const o = { type, size, width: type.width * size, boxes: hitboxes(type, size), beat, lead, y, hop, speedOffset: 0, gap: 0, frame: 0, timer: 0, followed: true, hit: false };
      o.x = beatX(o, t);
      if (o.x > game.width + 40) break; // Not due on screen yet.
      game.beatNext++;
      if (beat - t < 0.25) continue; // Too close to place fairly.
      game.obstacles.push(o);
    }
  };

  // ---- Busy songs: stuff flying past the dino ------------------------------------
  //
  // The louder, faster and denser the song gets, the more speed streaks tear
  // past.

  const flyby = { streaks: [] };

  const resetFlyby = () => {
    flyby.streaks = [];
  };

  const updateFlyby = (dt, speed = game.speed) => {
    const move = (speed * dt) / FRAME_MS;
    for (const s of flyby.streaks) s.x -= move * s.speed;
    flyby.streaks = flyby.streaks.filter((s) => s.x + s.length > 0);
    const busy = music.busy;
    // Per second: none when calm, up to ~40 streaks when wild.
    const streakRate = 40 * busy ** 1.5;
    // A chance each frame, so a song that picks up gets busy right away.
    if (Math.random() < (streakRate * dt) / 1000) {
      flyby.streaks.push({ x: game.width, y: randomNum(8, GROUND_LINE - 6), length: randomNum(10, 16 + 44 * busy), speed: 1.6 + Math.random() * 1.6, alpha: 0.2 + Math.random() * 0.35 });
    }
  };

  const drawFlyby = (ctx) => {
    ctx.save();
    // Streaks stay on the stage, clear of the song title and the controls.
    ctx.beginPath();
    ctx.rect(ground.left - 220, -HEIGHT, ground.right - ground.left + 440, HEIGHT * 3);
    ctx.clip();
    ctx.fillStyle = colors.text;
    for (const s of flyby.streaks) {
      ctx.globalAlpha = s.alpha;
      ctx.fillRect(s.x, s.y, s.length, 1);
    }
    ctx.restore();
  };

  // ---- Lyrics, on the top border --------------------------------------------------
  //
  // One line at a time, in the stretch of the top border between the volume
  // and the game switches (placeSwitches sizes it). It only touches the page
  // when the line changes.

  const lyricBar = el("div", "tty-lyricbar");
  const lyricText = el("span", "tty-lyricbar-text");
  lyricBar.append(lyricText);
  const lyricsView = { lyrics: undefined, current: -2 };

  const setLyric = (text, kind = "") => {
    if (lyricText.textContent === text && lyricText.dataset.kind === kind) return;
    lyricText.textContent = text;
    lyricText.dataset.kind = kind;
    lyricText.title = text;
    // Replay the fade-in for each new line.
    lyricText.classList.remove("is-new");
    void lyricText.offsetWidth;
    lyricText.classList.add("is-new");
  };

  // null while fetching; { synced, lines } once known.
  const showLyrics = (lyrics) => {
    if (lyrics === lyricsView.lyrics) return;
    lyricsView.lyrics = lyrics;
    lyricsView.current = -2;
    if (!lyrics) setLyric("fetching lyrics...", "note");
    else if (!lyrics.lines.length) setLyric("no lyrics for this one", "note");
  };

  const updateLyrics = (ms, fraction) => {
    const lyrics = lyricsView.lyrics;
    if (!lyrics?.lines.length) return;
    const lines = lyrics.lines;
    // Synced: the last line that has started. Unsynced: follow the song's
    // progress through the words.
    let current;
    if (lyrics.synced) {
      current = -1;
      while (current + 1 < lines.length && lines[current + 1].t <= ms) current++;
    } else {
      current = Math.min(lines.length - 1, Math.floor(fraction * lines.length));
    }
    if (current === lyricsView.current) return;
    lyricsView.current = current;
    setLyric(current < 0 ? "♪" : lines[current].text || "♪", lyrics.synced ? "" : "unsynced");
  };

  // ---- Song index: tempo and key for every song -----------------------------------
  //
  // Spotify's Mix feature knows each song's BPM and key. The desktop client
  // asks for them in batches, as "extended metadata" in protobuf, and this
  // asks the same way: a few hundred songs per request. Answers are kept in
  // localStorage, so each song is only asked about once. The up-next pane
  // asks first; Liked Songs fill in behind it, a batch every 1.5 seconds.
  //
  // The same request brings each song's tags: Spotify's own genre and mood
  // labels, each with a weight, like "house 0.94" or "chill 0.53". They are
  // what lets the console search by genre.

  const INDEX_KEY = "tty-song-index-v1";
  const AUDIO_ATTRIBUTES = 222; // Spotify's number for the BPM-and-key record.
  const songIndex = new Map(); // track id -> [bpm, key on the Camelot wheel], e.g. [174.9, "3A"]
  try {
    for (const [id, facts] of Object.entries(JSON.parse(localStorage.getItem(INDEX_KEY) ?? "{}"))) songIndex.set(id, facts);
  } catch {}
  const indexMisses = new Set(); // Songs Spotify has no numbers for. Asked again next session.

  const DESCRIPTORS = 6; // Spotify's number for a song's genre and mood tags.
  const TAGS_KEY = "tty-song-tags-v1";
  const tagNames = []; // Every tag seen, as [name, kind]: "g" a genre, "m" a mood, "o" anything else.
  const tagNumber = new Map(); // name -> its place in tagNames
  const songTags = new Map(); // track id -> [tag number, weight 0-100, tag number, weight, ...], strongest first
  try {
    const saved = JSON.parse(localStorage.getItem(TAGS_KEY) ?? "{}");
    for (const entry of saved.names ?? []) {
      tagNumber.set(entry[0], tagNames.length);
      tagNames.push(entry);
    }
    for (const [id, tags] of Object.entries(saved.songs ?? {})) songTags.set(id, tags);
  } catch {}
  const wantedNow = new Set();
  const wantedLater = new Set();
  let indexBusy = false;
  let indexDelay = 1500;

  // Just enough protobuf to write the request and read the reply.
  const pbVarint = (n) => {
    const out = [];
    while (n > 127) {
      out.push((n & 127) | 128);
      n = Math.floor(n / 128);
    }
    out.push(n);
    return out;
  };
  const pbField = (num, bytes) => [...pbVarint((num << 3) | 2), ...pbVarint(bytes.length), ...bytes];
  const pbText = (num, text) => pbField(num, [...new TextEncoder().encode(text)]);
  const pbRead = (buf) => {
    const fields = [];
    let p = 0;
    const varint = () => {
      let n = 0;
      let scale = 1;
      let byte;
      do {
        byte = buf[p++];
        n += (byte & 127) * scale;
        scale *= 128;
      } while (byte & 128 && p < buf.length);
      return n;
    };
    while (p < buf.length) {
      const tag = varint();
      const num = Math.floor(tag / 8);
      const type = tag & 7;
      if (type === 0) fields.push([num, varint()]);
      else if (type === 1) {
        fields.push([num, new DataView(buf.buffer, buf.byteOffset + p, 8).getFloat64(0, true)]);
        p += 8;
      } else if (type === 2) {
        const length = varint();
        fields.push([num, buf.subarray(p, p + length)]);
        p += length;
      } else if (type === 5) {
        fields.push([num, new DataView(buf.buffer, buf.byteOffset + p, 4).getFloat32(0, true)]);
        p += 4;
      } else break;
    }
    return fields;
  };
  const pbAll = (fields, num) => fields.filter(([n]) => n === num).map(([, value]) => value);
  const pbString = (bytes) => (bytes ? new TextDecoder().decode(bytes) : "");

  // Tempo and key, and tags, for a batch of songs. Returns { facts, tags }, each a Map by track id.
  const fetchSongRecords = async (ids) => {
    const body = new Uint8Array(
      ids.flatMap((id) => pbField(2, [...pbText(1, `spotify:track:${id}`), ...pbField(2, [8, ...pbVarint(AUDIO_ATTRIBUTES)]), ...pbField(2, [8, ...pbVarint(DESCRIPTORS)])])),
    );
    const res = await fetch("https://spclient.wg.spotify.com/extended-metadata/v0/extended-metadata", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${S.Platform.AuthorizationAPI?.getState?.()?.token?.accessToken}`,
        "Content-Type": "application/protobuf",
      },
      body,
    });
    if (!res.ok) throw new Error(`song records: ${res.status}`);
    const facts = new Map();
    const tags = new Map();
    // Reply > one list per kind of record > one entry per song > the record, wrapped.
    for (const list of pbAll(pbRead(new Uint8Array(await res.arrayBuffer())), 2)) {
      const fields = pbRead(list);
      const kind = pbAll(fields, 2)[0];
      for (const entry of pbAll(fields, 3)) {
        const parts = pbRead(entry);
        const id = pbString(pbAll(parts, 2)[0]).split(":").pop();
        const wrapped = pbAll(parts, 3)[0];
        const record = wrapped && pbAll(pbRead(wrapped), 2)[0];
        if (!id || !record) continue;
        if (kind === AUDIO_ATTRIBUTES) {
          const attributes = pbRead(record);
          const bpm = pbAll(attributes, 1)[0] ?? 0;
          const key = pbAll(attributes, 2)[0];
          const camelot = key && pbAll(pbRead(key), 3)[0];
          const wheel = camelot ? pbString(pbAll(pbRead(camelot), 1)[0]) : "";
          if (bpm > 0 || wheel) facts.set(id, [Math.round(bpm * 10) / 10, wheel]);
        } else if (kind === DESCRIPTORS) {
          // Each tag: its name, a weight from 0 to 1, and what sort of tag it is (1 a genre, 2 a mood).
          const found = pbAll(pbRead(record), 1).map((raw) => {
            const tag = pbRead(raw);
            const sorts = pbAll(tag, 3).flatMap((sort) => (sort instanceof Uint8Array ? [...sort] : [sort]));
            return { name: pbString(pbAll(tag, 1)[0]).toLowerCase(), weight: pbAll(tag, 2)[0] ?? 0, kind: sorts.includes(1) ? "g" : sorts.includes(2) ? "m" : "o" };
          });
          const kept = found.filter((tag) => tag.name && tag.weight >= 0.45).sort((a, b) => b.weight - a.weight).slice(0, 10);
          tags.set(
            id,
            kept.flatMap((tag) => {
              if (!tagNumber.has(tag.name)) {
                tagNumber.set(tag.name, tagNames.length);
                tagNames.push([tag.name, tag.kind]);
              }
              return [tagNumber.get(tag.name), Math.round(tag.weight * 100)];
            }),
          );
        }
      }
    }
    return { facts, tags };
  };

  const saveIndex = () => {
    // Past 30,000 songs, the oldest entries go first.
    if (songIndex.size > 30000) for (const id of [...songIndex.keys()].slice(0, songIndex.size - 25000)) songIndex.delete(id);
    for (const id of songTags.keys()) if (!songIndex.has(id) && songTags.size > 30000) songTags.delete(id);
    try {
      localStorage.setItem(INDEX_KEY, JSON.stringify(Object.fromEntries(songIndex)));
      localStorage.setItem(TAGS_KEY, JSON.stringify({ names: tagNames, songs: Object.fromEntries(songTags) }));
    } catch {}
  };

  const pumpIndex = async () => {
    if (indexBusy || (!wantedNow.size && !wantedLater.size)) return;
    indexBusy = true;
    const ids = [...wantedNow, ...wantedLater].slice(0, 200);
    try {
      const found = await fetchSongRecords(ids);
      for (const id of ids) {
        wantedNow.delete(id);
        wantedLater.delete(id);
        if (found.facts.has(id)) songIndex.set(id, found.facts.get(id));
        else if (!songIndex.has(id)) indexMisses.add(id);
        songTags.set(id, found.tags.get(id) ?? []);
      }
      saveIndex();
      indexDelay = 1500;
      queueSignature = null; // Redraw up next with the new numbers.
    } catch {
      indexDelay = Math.min(indexDelay * 4, 600000); // Back off, up to 10 minutes.
    }
    indexBusy = false;
    if (wantedNow.size || wantedLater.size) nap(wantedNow.size ? 300 : indexDelay).then(pumpIndex);
  };

  const trackId = (uri) => (/^spotify:track:([A-Za-z0-9]{22})$/.exec(uri ?? "") ?? [])[1];
  const songFacts = (uri) => songIndex.get(trackId(uri));
  // A song's tags, strongest first: [{ name: "house", kind: "g", weight: 0.94 }, ...]
  const tagsOf = (uri) => {
    const pairs = songTags.get(trackId(uri)) ?? [];
    const tags = [];
    for (let i = 0; i < pairs.length; i += 2) tags.push({ name: tagNames[pairs[i]][0], kind: tagNames[pairs[i]][1], weight: pairs[i + 1] / 100 });
    return tags;
  };

  const wantSongs = (uris, now) => {
    let added = false;
    for (const uri of uris) {
      const id = trackId(uri);
      if (!id || (songIndex.has(id) && songTags.has(id)) || indexMisses.has(id)) continue;
      const wanted = now ? wantedNow : wantedLater;
      if (!wanted.has(id)) added = true;
      wanted.add(id);
    }
    if (added && !indexBusy) nap(now ? 0 : indexDelay).then(pumpIndex);
  };

  // Liked Songs, a page at a time. Only songs not yet in the index are asked about.
  const indexLibrary = async () => {
    try {
      for (let offset = 0; ; offset += 500) {
        const page = await S.Platform.LibraryAPI?.getTracks?.({ limit: 500, offset });
        const items = page?.items ?? [];
        wantSongs(items.map((item) => item.uri), false);
        wantShapes(items.map((item) => item.uri), false);
        if (items.length < 500) break;
      }
    } catch {}
  };
  nap(20000).then(indexLibrary);

  // ---- Song shape: intro, outro, lift and an energy curve, from the audio analysis ----
  //
  // The analysis is about half a megabyte a song, so only a few numbers are kept:
  // [intro seconds, intro bars, outro seconds, outro bars, lift seconds (0 for none),
  //  energy curve, loudness in dB], for example [12, 7, 4, 1, 177, "6785678988587995", -5.6].
  // All of it is read off loudness, nothing else. The intro is the time before the
  // song first holds its full level for four bars, and the outro is the time after it
  // last does. Full level is within 3 dB of the song's middle bar. The lift is where
  // the level jumps most (eight bars against the four before them), kept when the jump
  // is 4 dB or more: usually a drop after a breakdown. The curve is the song in 16
  // equal slices, 9 for its loudest slice and one less for every 1.5 dB under it.
  // The playing song and up next are looked up first. Liked Songs fill in behind,
  // one song every 5 seconds, so a big library takes hours across sessions.

  const SHAPE_KEY = "tty-song-shape-v1";
  const songShapes = new Map();
  try {
    for (const [id, shape] of Object.entries(JSON.parse(localStorage.getItem(SHAPE_KEY) ?? "{}"))) songShapes.set(id, shape);
  } catch {}
  const shapeMisses = new Set(); // Songs with no analysis, or too short to read. Asked again next session.
  const shapeNow = new Set();
  const shapeLater = new Set();
  let shapeBusy = false;
  let shapeWaiting = false;
  let shapeDelay = 5000;

  const shapeOf = (a) => {
    const end = a.seconds || a.sections.at(-1)?.end || 0;
    const bars = a.bars;
    if (bars.length < 16 || end < 30) return null;
    const segments = a.segments;
    // The level between two times: each sound's peak, weighted by how long it lasts.
    const level = (from, to) => {
      let sum = 0;
      let weight = 0;
      for (let i = indexAt(segments, from); i < segments.length && segments[i].t < to; i += 1) {
        const overlap = Math.min(to, segments[i + 1]?.t ?? end) - Math.max(from, segments[i].t);
        if (overlap <= 0) continue;
        sum += Math.max(-60, segments[i].loud) * overlap;
        weight += overlap;
      }
      return weight ? sum / weight : -60;
    };
    const slices = Array.from({ length: 16 }, (_, i) => level((i * end) / 16, ((i + 1) * end) / 16));
    const top = Math.max(...slices);
    const curve = slices.map((v) => Math.max(0, Math.min(9, Math.round(9 - (top - v) / 1.5)))).join("");
    const levels = bars.map((t, i) => level(t, bars[i + 1] ?? end));
    const full = [...levels].sort((p, q) => p - q)[levels.length >> 1] - 3;
    const holds = (i) => levels[i] >= full && levels[i + 1] >= full && levels[i + 2] >= full && levels[i + 3] >= full;
    let first = 0;
    while (first < levels.length - 4 && !holds(first)) first += 1;
    let last = levels.length - 1;
    while (last > 3 && !holds(last - 3)) last -= 1;
    const mean = (from, to) => levels.slice(from, to).reduce((sum, v) => sum + v, 0) / (to - from);
    let lift = 0;
    let jump = 4;
    for (let i = first + 8; i + 8 <= levels.length; i += 1) {
      const rise = mean(i, i + 8) - mean(i - 4, i);
      if (rise >= jump) {
        jump = rise;
        lift = bars[i];
      }
    }
    return [Math.round(bars[first]), first, Math.round(end - (bars[last + 1] ?? end)), levels.length - 1 - last, Math.round(lift), curve, Math.round(a.loudness * 10) / 10];
  };

  const saveShapes = () => {
    if (songShapes.size > 30000) for (const id of [...songShapes.keys()].slice(0, songShapes.size - 25000)) songShapes.delete(id);
    try {
      localStorage.setItem(SHAPE_KEY, JSON.stringify(Object.fromEntries(songShapes)));
    } catch {}
  };

  // Keep the shape of an analysis that was fetched anyway, such as the playing song's for the games.
  const keepShape = (id, analysis) => {
    const shape = analysis && shapeOf(analysis);
    shapeNow.delete(id);
    shapeLater.delete(id);
    if (!shape) {
      shapeMisses.add(id);
      return;
    }
    songShapes.set(id, shape);
    saveShapes();
  };

  // A song's shape: { intro, introBars, outro, outroBars, lift, energy, loudness }, or nothing.
  const songShape = (uri) => {
    const shape = songShapes.get(trackId(uri));
    return shape ? { intro: shape[0], introBars: shape[1], outro: shape[2], outroBars: shape[3], lift: shape[4], energy: shape[5], loudness: shape[6] } : undefined;
  };

  const pumpShapes = async () => {
    if (shapeBusy || (!shapeNow.size && !shapeLater.size)) return;
    shapeBusy = true;
    const id = [...shapeNow, ...shapeLater][0];
    const note = {};
    const analysis = await fetchAnalysis(id, note);
    if (analysis || note.status === 404 || note.status === 200) {
      keepShape(id, analysis);
      shapeDelay = 5000;
    } else shapeDelay = Math.min(shapeDelay * 4, 600000); // Refused or offline: back off, up to 10 minutes.
    shapeBusy = false;
    if (shapeNow.size || shapeLater.size) shapeSoon(shapeNow.size && shapeDelay === 5000 ? 1500 : shapeDelay);
  };

  // One timer at a time, so the pace holds however often songs are asked for.
  const shapeSoon = (ms) => {
    if (shapeWaiting) return;
    shapeWaiting = true;
    nap(ms).then(() => {
      shapeWaiting = false;
      pumpShapes();
    });
  };

  const wantShapes = (uris, now) => {
    let added = false;
    for (const uri of uris) {
      const id = trackId(uri);
      if (!id || songShapes.has(id) || shapeMisses.has(id)) continue;
      const wanted = now ? shapeNow : shapeLater;
      if (!wanted.has(id)) added = true;
      wanted.add(id);
    }
    if (added && !shapeBusy) shapeSoon(now ? 1500 : shapeDelay);
  };

  // ---- Up next, on the right -----------------------------------------------------
  //
  // The next tracks from the player's own queue, in a pane matching the one
  // around the cover. Songs you queued yourself get a lit number. Click one
  // to jump to it, the way Spotify's own queue does (skipTo with its uid).

  const queueBox = el("div", "tty-queue");
  queueBox.setAttribute("aria-label", "Up next");
  const queueList = el("ol", "tty-queue-list");
  // On the pane's top border: the smooth command, then the playing song's BPM and key.
  const queueBar = el("div", "tty-queue-bar");
  const smoothButton = el("button", "tty-queue-smooth", "smooth");
  smoothButton.type = "button";
  const shiftButton = el("button", "tty-queue-smooth tty-queue-shift", "shift");
  shiftButton.type = "button";
  const queueNow = el("span", "tty-queue-now");
  queueBar.append(smoothButton, shiftButton, queueNow);
  // Drag up next's inner edge to set the width of both side panes (they always match).
  const SIDE_KEY = "tty-side-width";
  let sideCap = Number(localStorage.getItem(SIDE_KEY)) || 560;
  const queueGrip = el("div", "tty-queue-grip");
  queueGrip.title = "Drag to resize the side panes";
  queueGrip.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    try {
      queueGrip.setPointerCapture(event.pointerId);
    } catch {}
    root.classList.add("tty-resizing");
    const move = (at) => {
      sideCap = Math.round(Math.max(200, Math.min(560, queueBox.getBoundingClientRect().right - at.clientX)));
      placeSwitches();
    };
    const done = () => {
      queueGrip.removeEventListener("pointermove", move);
      root.classList.remove("tty-resizing");
      try {
        localStorage.setItem(SIDE_KEY, String(sideCap));
      } catch {}
    };
    queueGrip.addEventListener("pointermove", move);
    queueGrip.addEventListener("pointerup", done, { once: true });
    queueGrip.addEventListener("pointercancel", done, { once: true });
  });
  queueBox.append(queueGrip, queueBar, queueList);
  let queueSignature = null;

  // "175  3A": tempo in beats per minute, then the key's place on the Camelot
  // wheel, where neighbouring numbers and the same number mix cleanly.
  const mixLabel = (facts) => {
    const mix = el("span", "tty-queue-mix");
    mix.append(el("span", "tty-queue-bpm", facts[0] ? String(Math.round(facts[0])) : ""), el("span", "tty-queue-key", facts[1] ?? ""));
    return mix;
  };

  // How well one song runs into the next, from the two things a DJ matches.
  //   Tempo: within 6% is close enough to beatmatch. Half and double time
  //   count as the same tempo, since 87 and 174 share a beat.
  //   Key: the same spot on the Camelot wheel, one step round it, or its
  //   major/minor twin.
  // "clean" fits on both, "rough" on neither. The cost is what smooth adds up.
  const transition = (from, to) => {
    let tempo = null;
    if (from?.[0] && to?.[0]) {
      const octaves = Math.abs(Math.log2(to[0] / from[0])) % 1;
      tempo = 2 ** Math.min(octaves, 1 - octaves) - 1; // 0.06 = 6% apart
    }
    let key = null;
    const a = /^(\d+)([AB])$/.exec(from?.[1] ?? "");
    const b = /^(\d+)([AB])$/.exec(to?.[1] ?? "");
    if (a && b) {
      const steps = Math.min((a[1] - b[1] + 12) % 12, (b[1] - a[1] + 12) % 12);
      key = steps === 0 ? (a[2] === b[2] ? 0 : 0.4) : steps === 1 && a[2] === b[2] ? 0.4 : 2;
    }
    const tempoFits = tempo !== null && tempo <= 0.06;
    const keyFits = key !== null && key < 2;
    return {
      keyFits,
      cost: (tempo === null ? 1.5 : Math.min(tempo / 0.04, 3)) + (key ?? 1.5),
      grade: tempoFits && keyFits ? "clean" : tempo !== null && key !== null && !tempoFits && !keyFits ? "rough" : "",
    };
  };

  // The order of `songs` that runs smoothest after `first`. Start with the
  // nearest song each time, then keep flipping stretches and moving single
  // songs while the total gets lower. Thirty songs take a few milliseconds.
  const smoothest = (first, songs) => {
    const cost = (a, b) => transition(a?.facts, b?.facts).cost;
    const total = (order) => order.reduce((sum, song, i) => sum + cost(i ? order[i - 1] : first, song), 0);
    let order = [];
    const left = [...songs];
    let last = first;
    while (left.length) {
      let best = 0;
      for (let i = 1; i < left.length; i += 1) if (cost(last, left[i]) < cost(last, left[best]) - 1e-9) best = i;
      last = left.splice(best, 1)[0];
      order.push(last);
    }
    let score = total(order);
    for (let pass = 0, improved = true; improved && pass < 40; pass += 1) {
      improved = false;
      for (let i = 0; i < order.length; i += 1) {
        for (let j = 0; j < order.length; j += 1) {
          if (i === j) continue;
          const flipped = i < j ? [...order.slice(0, i), ...order.slice(i, j + 1).reverse(), ...order.slice(j + 1)] : null;
          const moved = [...order];
          moved.splice(j, 0, moved.splice(i, 1)[0]);
          for (const candidate of [flipped, moved]) {
            if (!candidate) continue;
            const candidateScore = total(candidate);
            if (candidateScore < score - 1e-9) {
              order = candidate;
              score = candidateScore;
              improved = true;
            }
          }
        }
      }
    }
    // Leave the queue alone unless the gain is real.
    return score < total(songs) - 0.5 ? order : songs;
  };

  // The upcoming songs smooth works on: the next 30, split into the songs
  // you queued yourself and the ones coming from the playlist or album.
  // Spotify plays queued songs first, so each group is ordered on its own.
  const SMOOTH_WINDOW = 30;
  const upcoming = () => (state().nextItems ?? []).filter((item) => /^spotify:(track|episode|local):/.test(item?.uri ?? ""));
  const withFacts = (item) => ({ item, facts: songFacts(item.uri) });
  const sameSong = (a, b) => (a?.uid && b?.uid ? a.uid === b.uid : a?.uri === b?.uri);
  const smoothGroups = () => {
    const next = upcoming();
    const ahead = next.slice(0, SMOOTH_WINDOW);
    const queued = [];
    while (queued.length < ahead.length && ahead[queued.length].provider === "queue") queued.push(ahead[queued.length]);
    const rest = ahead.slice(queued.length);
    // Spotify finds a song to move by its queue id, or by its address when it
    // has none. A song that can't be told apart from another copy stays put.
    const count = (value, of) => next.filter((item) => of(item) === value).length;
    const distinct = (item) => (item.uid ? count(item.uid, (other) => other.uid) === 1 : count(item.uri, (other) => other.uri) === 1);
    return [
      { songs: queued, after: next[queued.length] },
      { songs: rest, after: next[ahead.length] },
    ].filter((group) => group.songs.length > 1 && group.songs.every(distinct) && (!group.after || distinct(group.after)));
  };

  const cleanCount = (first, items) => items.reduce((count, item, i) => count + (transition(songFacts(i ? items[i - 1].uri : first), songFacts(item.uri)).grade === "clean" ? 1 : 0), 0);

  // Put `wanted` in that order. Spotify's reorder moves songs to sit before
  // one that stays put: the song after the group, or the group's own last.
  const reorder = async (wanted, after) => {
    const ref = (item) => ({ uid: item.uid, uri: item.uri });
    const anchor = after ?? wanted.at(-1);
    const moving = after ? wanted : wanted.slice(0, -1);
    if (!moving.length) return;
    await S.Platform.PlayerAPI.reorderQueue(moving.map(ref), { before: ref(anchor) });
    // Wait for the player to report the new order before touching it again.
    for (let tries = 0; tries < 30; tries += 1) {
      const next = upcoming();
      const at = next.findIndex((item) => sameSong(item, wanted[0]));
      if (at >= 0 && wanted.every((item, i) => sameSong(next[at + i], item))) return;
      await nap(100);
    }
  };

  let smoothUndo = null; // { groups: the orders before smooth, signature: the queue smooth left behind }
  let smoothBusy = false;
  let smoothNote = null; // { text, until }
  const windowSignature = () => upcoming().slice(0, SMOOTH_WINDOW).map((item) => item.uid ?? item.uri).join("|");
  const note = (text) => {
    smoothNote = { text, until: Date.now() + 4000 };
    showSmooth();
  };

  const showSmooth = () => {
    if (smoothUndo && smoothUndo.signature !== windowSignature()) smoothUndo = null; // The queue moved on.
    if (smoothNote && Date.now() > smoothNote.until) smoothNote = null;
    const text = smoothBusy ? "..." : smoothNote ? smoothNote.text : smoothUndo ? "undo" : "smooth";
    if (smoothButton.textContent !== text) smoothButton.textContent = text;
    smoothButton.classList.toggle("is-note", Boolean(smoothBusy || smoothNote));
    smoothButton.hidden = upcoming().length < 3;
    smoothButton.title = smoothUndo ? "Put the queue back the way it was" : "Reorder the next 30 songs so tempos and keys run into each other";
  };

  const smooth = async () => {
    if (smoothBusy || smoothNote) return;
    smoothBusy = true;
    showSmooth();
    try {
      if (smoothUndo) {
        for (const group of smoothUndo.groups) await reorder(group.songs, group.after);
        smoothUndo = null;
        smoothBusy = false;
        note("undone");
        return;
      }
      const current = state().item?.uri;
      const ahead = upcoming().slice(0, SMOOTH_WINDOW);
      wantSongs([current, ...ahead.map((item) => item.uri)], true);
      for (let tries = 0; tries < 20 && ahead.some((item) => trackId(item.uri) && !songFacts(item.uri) && !indexMisses.has(trackId(item.uri))); tries += 1) {
        await nap(150); // Numbers for songs just outside the pane are still arriving.
      }
      const before = cleanCount(current, ahead);
      const groups = smoothGroups();
      const undo = [];
      let first = { facts: songFacts(current) };
      let changed = false;
      for (const group of groups) {
        const songs = group.songs.map(withFacts);
        const order = smoothest(first, songs);
        first = order.at(-1);
        if (order.every((song, i) => song === songs[i])) continue;
        undo.push({ songs: group.songs, after: group.after });
        await reorder(order.map((song) => song.item), group.after);
        changed = true;
      }
      smoothBusy = false;
      if (!changed) {
        note("already smooth");
        return;
      }
      smoothUndo = { groups: undo, signature: windowSignature() };
      queueSignature = null;
      note(`${before} > ${cleanCount(current, upcoming().slice(0, SMOOTH_WINDOW))} clean`);
    } catch {
      smoothBusy = false;
      note("couldn't reorder");
    }
  };
  smoothButton.addEventListener("click", () => {
    smooth();
    smoothButton.blur(); // So the keys go back to the game.
  });

  // ---- Shift: change the vibe ----
  // Picks a genre from your own songs that the playing song and the next few don't
  // carry, at random, and queues six songs of it to play next. The first one is the
  // best mix out of the playing song, and the six run into each other. Click again
  // to take them back out.
  const SHIFT_SONGS = 6;
  let shiftUndo = null; // { uris, signature }
  let shiftBusy = false;
  let shiftNote = null; // { text, until }
  const shiftSays = (text) => {
    shiftNote = { text, until: Date.now() + 4000 };
    showShift();
  };
  const showShift = () => {
    if (shiftUndo && !upcoming().some((item) => item.provider === "queue" && shiftUndo.uris.includes(item.uri))) shiftUndo = null; // They've played or gone.
    if (shiftNote && Date.now() > shiftNote.until) shiftNote = null;
    const text = shiftBusy ? "..." : shiftNote ? shiftNote.text : shiftUndo ? "undo" : "shift";
    if (shiftButton.textContent !== text) shiftButton.textContent = text;
    shiftButton.classList.toggle("is-note", Boolean(shiftBusy || shiftNote));
    shiftButton.hidden = !state().item;
    shiftButton.title = shiftUndo ? `Take the ${shiftUndo.name} songs back out of the queue` : "Change the vibe: queue six songs from a different genre in your library, starting with one that mixes out of this song";
  };
  const shiftVibe = async () => {
    const current = state().item?.uri;
    const words = (name) => name.split(" ");
    const near = new Set([current, ...upcoming().slice(0, 5).map((item) => item.uri)].flatMap((uri) => tagsOf(uri).filter((tag) => tag.kind === "g").slice(0, 3).flatMap((tag) => words(tag.name))));
    const { songs: pool } = await songsFor(null);
    // A real vibe in this library: one of its 40 commonest genres, sharing no word with what's playing ("house" rules out "deep house").
    const choices = commonTags(pool).filter((tag) => tag[1] === "g" && tag[2] >= 25).slice(0, 40).filter((tag) => !words(tag[0]).some((word) => near.has(word)));
    if (!choices.length) return null;
    const name = choices[Math.floor(Math.random() * choices.length)][0];
    const tag = { name, numbers: new Set([tagNumber.get(name)]) };
    const playing = songFacts(current);
    // The same song often sits in a library twice (a single and the album). Count it once.
    const sameName = (name, artists) => `${name.toLowerCase().replace(/ [-(].*$/, "")}|${artists.split(", ")[0].toLowerCase()}`;
    const playingItems = [state().item, ...upcoming()].filter(Boolean);
    const skip = new Set([...playingItems.map((item) => item.uri), ...playingItems.map((item) => sameName(item.name ?? "", (item.artists ?? []).map((a) => a.name).join(", ")))]);
    const seen = new Set();
    const fits = pool
      .filter((song) => {
        const twin = sameName(song.name, song.artists);
        if (skip.has(song.uri) || skip.has(twin) || seen.has(twin)) return false;
        seen.add(twin);
        return song.ms > 90000 && song.ms < 600000 && songFacts(song.uri) && tagWeight(song.uri, tag) >= 0.5;
      })
      .map((song) => ({ song, facts: songFacts(song.uri), strength: tagWeight(song.uri, tag) + Math.random() * 0.3 }))
      .sort((a, b) => b.strength - a.strength)
      .slice(0, 30);
    if (fits.length < SHIFT_SONGS) return null;
    // The way in: of these, the one that mixes best out of the playing song.
    fits.sort((a, b) => transition(playing, a.facts).cost - transition(playing, b.facts).cost);
    const bridge = fits[0];
    // The rest stay near the way-in's tempo (within 12%, half and double time count), so the new vibe holds together.
    const rest = fits.slice(1).filter((entry) => tempoApart(bridge.facts[0], entry.facts[0]) <= 0.12).sort(() => Math.random() - 0.5).slice(0, SHIFT_SONGS - 1);
    if (rest.length < SHIFT_SONGS - 1) return null;
    return { name, songs: [bridge, ...smoothest(bridge, rest)].map((entry) => entry.song) };
  };
  const shift = async () => {
    if (shiftBusy) return { busy: true };
    shiftBusy = true;
    showShift();
    try {
      if (shiftUndo) {
        const out = upcoming().filter((item) => item.provider === "queue" && shiftUndo.uris.includes(item.uri));
        await within(player.removeFromQueue(out.map((item) => ({ uri: item.uri, uid: item.uid }))));
        shiftUndo = null;
        shiftBusy = false;
        shiftSays("undone");
        return { undone: true };
      }
      const picked = await shiftVibe();
      if (!picked) {
        shiftBusy = false;
        shiftSays("no other vibe");
        return;
      }
      const uris = picked.songs.map((song) => song.uri);
      const queuedBefore = upcoming().filter((item) => item.provider === "queue");
      // Spotify sometimes drops a queue change; check it took and send it again.
      for (let tries = 0; tries < 3; tries += 1) {
        await within(player.addToQueue(uris.map((uri) => ({ uri }))));
        if (await settle(() => uris.every((uri) => upcoming().some((item) => item.provider === "queue" && item.uri === uri)))) break;
        await nap(700);
      }
      // New songs join the end of your queue. A vibe change should come next, so they go first.
      const added = uris.map((uri) => upcoming().find((item) => item.provider === "queue" && item.uri === uri)).filter(Boolean);
      if (queuedBefore.length && added.length) await reorder(added, queuedBefore[0]);
      shiftUndo = { uris, name: picked.name };
      queueSignature = null;
      shiftBusy = false;
      shiftSays(`> ${picked.name}`);
      return picked;
    } catch {
      shiftBusy = false;
      shiftSays("couldn't shift");
    }
  };
  shiftButton.addEventListener("click", () => {
    if (!shiftNote) shift(); // A second click during the note is a double click, not an undo.
    shiftButton.blur();
  });

  const renderQueue = () => {
    showSmooth();
    showShift();
    const current = state().item?.uri;
    const items = upcoming().slice(0, 12);
    wantSongs([current, ...items.map((item) => item.uri)], true);
    wantShapes([current, ...items.map((item) => item.uri)], true);
    const signature = [current, ...items.map((item) => item.uid ?? item.uri)].map((name, i) => `${name}${songFacts(i ? items[i - 1].uri : current) ? "+" : ""}`).join("|");
    if (signature === queueSignature) return;
    queueSignature = signature;
    const playing = songFacts(current);
    queueNow.replaceChildren(...(playing ? [el("span", "tty-queue-now-word", "now"), mixLabel(playing)] : []));
    queueNow.title = playing ? `Playing now: ${Math.round(playing[0])} BPM, key ${playing[1]}` : "";
    if (!items.length) {
      queueList.replaceChildren(el("li", "tty-queue-note", "nothing up next"));
      return;
    }
    queueList.replaceChildren(
      ...items.map((item, i) => {
        const row = el("li", item.provider === "queue" ? "tty-queue-row is-queued" : "tty-queue-row");
        const artists = (item.artists ?? []).map((artist) => artist.name).join(", ");
        const play = el("button", "tty-queue-play");
        play.type = "button";
        const facts = songFacts(item.uri);
        // Bright numbers: this song mixes cleanly with the one before it. Dim: it clashes.
        const grade = transition(songFacts(i ? items[i - 1].uri : current), facts).grade;
        if (grade) row.classList.add(`is-${grade}`);
        const mixes = grade === "clean" ? ", mixes cleanly with the song before" : grade === "rough" ? ", clashes with the song before" : "";
        play.title = `Play ${artists ? `${item.name} - ${artists}` : item.name ?? ""}${facts ? ` (${Math.round(facts[0])} BPM, key ${facts[1]}${mixes})` : ""}`;
        play.addEventListener("click", () => {
          S.Platform.PlayerAPI?.skipTo?.({ uid: item.uid, uri: item.uri });
          play.blur(); // So the keys go back to the game.
        });
        play.append(el("span", "tty-queue-num", String(i + 1).padStart(2, "0")), el("span", "tty-queue-title", item.name ?? ""), el("span", "tty-queue-artist", artists));
        if (facts) play.append(mixLabel(facts));
        row.append(play);
        return row;
      }),
    );
  };

  const placeQueue = () => {
    const right = document.querySelector(".tty-right");
    if (right && queueBox.parentElement !== right) right.prepend(queueBox);
  };

  // ---- Console: the prompt takes commands --------------------------------------
  //
  // Click the prompt in the top bar, or press ` (backtick), and type. Commands
  // search Liked Songs by tempo and key, queue what they find, smooth the
  // queue and build sets. They all run on the song index above.

  let library = null;
  let libraryAt = 0;
  // When each song came out, by year. LibraryAPI leaves it out, but the same songs read
  // as a playlist (spotify:user:@:collection) carry a release date, and so do playlists.
  const releaseYears = new Map(); // track uri -> year
  const releasedIn = (uri) => releaseYears.get(uri) ?? 0;
  const noteRelease = (item) => {
    const year = Number(item?.release?.isoString?.slice(0, 4));
    if (year && trackId(item.uri)) releaseYears.set(item.uri, year);
  };
  const loadLibrary = async () => {
    if (library && Date.now() - libraryAt < 600000) return library;
    const songs = [];
    for (let offset = 0; ; offset += 500) {
      const page = await S.Platform.LibraryAPI.getTracks({ limit: 500, offset });
      const items = page?.items ?? [];
      for (const item of items) {
        if (!trackId(item.uri)) continue;
        songs.push({ uri: item.uri, name: item.name ?? "", artists: (item.artists ?? []).map((artist) => artist.name).join(", "), ms: item.duration?.milliseconds ?? 0, year: item.addedAt ? new Date(item.addedAt).getFullYear() : 0 });
      }
      if (items.length < 500) break;
    }
    library = songs;
    libraryAt = Date.now();
    wantSongs(songs.map((song) => song.uri), false);
    // Release years arrive in the background. Until they do, a decade search finds fewer songs.
    if (!releaseYears.size)
      (async () => {
        for (let offset = 0; ; offset += 500) {
          const page = await S.Platform.PlaylistAPI.getContents("spotify:user:@:collection", { limit: 500, offset });
          const items = page?.items ?? [];
          items.forEach(noteRelease);
          if (items.length < 500) break;
        }
      })().catch(() => {});
    return songs;
  };

  const consoleBox = el("div", "tty-console");
  consoleBox.hidden = true;
  const consoleOut = el("div", "tty-console-out");
  const consoleLine = el("label", "tty-console-line");
  const consolePrompt = el("span", "tty-console-prompt");
  const consoleInput = el("input", "tty-console-input");
  consoleInput.type = "text";
  consoleInput.spellcheck = false;
  consoleInput.autocomplete = "off";
  consoleInput.setAttribute("aria-label", "Command");
  consoleLine.append(consolePrompt, consoleInput);
  // The console is a pane in Spotify's own layout, sharing the main view's
  // cell: docked under it or beside it. Drag its title to move it, the edge
  // facing the main view to resize it.
  const consoleGrip = el("div", "tty-console-grip");
  const consoleBar = el("div", "tty-console-bar");
  const consoleTitle = el("span", "tty-console-title", "console");
  const dockButton = el("button", "tty-console-button");
  const closeButton = el("button", "tty-console-button", "x");
  dockButton.type = "button";
  closeButton.type = "button";
  closeButton.title = "Close the console (Esc)";
  consoleBar.append(consoleTitle, dockButton, closeButton);
  consoleBox.append(consoleGrip, consoleBar, consoleOut, consoleLine);
  const dockHint = el("div", "tty-dock-hint"); // Shows where the pane will land while you drag it.
  dockHint.hidden = true;
  document.body.append(dockHint);

  const print = (text, kind) => {
    const row = el("div", kind ? `tty-console-row is-${kind}` : "tty-console-row", text);
    consoleOut.append(row);
    while (consoleOut.childElementCount > 300) consoleOut.firstElementChild.remove();
    consoleOut.scrollTop = consoleOut.scrollHeight;
    return row;
  };

  const queueSongs = async (songs) => {
    if (!songs.length) return;
    await S.Platform.PlayerAPI.addToQueue(songs.map((song) => ({ uri: song.uri })));
    print(songs.length === 1 ? `queued ${songs[0].name}` : `queued ${songs.length} songs`, "ok");
  };

  // A numbered list. "add" and "play" pick from the last one by number, and
  // a click on a row queues that song. In a set, rows are graded against the
  // song before them, like up next.
  let results = [];
  let resultsName = ""; // What the last list was, for a playlist's default name and for the model.
  const printSongs = (songs, before) => {
    results = songs;
    songs.forEach((song, i) => {
      const row = el("button", "tty-console-song");
      row.type = "button";
      row.title = "Add to the queue";
      const facts = songFacts(song.uri);
      if (before !== undefined) {
        const grade = transition(i ? songFacts(songs[i - 1].uri) : before, facts).grade;
        if (grade) row.classList.add(`is-${grade}`);
      }
      row.append(el("span", "tty-console-num", String(i + 1).padStart(2, " ")), el("span", "tty-console-name", song.name), el("span", "tty-console-artist", song.artists));
      if (facts) row.append(mixLabel(facts));
      row.addEventListener("click", () => {
        queueSongs([song]);
        consoleInput.focus();
      });
      consoleOut.append(row);
    });
    consoleOut.scrollTop = consoleOut.scrollHeight;
  };

  // "1 3 5", "2-6" or "all", as songs from the last list.
  const pick = (args) => {
    const picked = [];
    for (const arg of args) {
      const range = /^(\d+)(?:-(\d+))?$/.exec(arg);
      if (arg.toLowerCase() === "all") picked.push(...results);
      else if (range) for (let n = Number(range[1]); n <= Number(range[2] ?? range[1]); n += 1) if (results[n - 1]) picked.push(results[n - 1]);
    }
    return [...new Set(picked)];
  };

  // ---- Your songs: Liked Songs plus the playlists you made ----
  //
  // Commands search "your songs" unless told otherwise. A command can end
  // with "in <playlist>" to look in one playlist (any in your library, yours
  // or followed), "in liked" for Liked Songs alone, or "in library" for
  // every playlist you have. Your own playlists are read in the background,
  // four at a time, the first time the console is used.
  let playlists = null; // [{ uri, name, own, total, songs: null until read }]
  const loadPlaylists = async () => {
    if (playlists) return playlists;
    const root = await S.Platform.RootlistAPI.getContents({ limit: 5000, offset: 0 });
    const found = [];
    const walk = (items) => {
      for (const item of items ?? []) {
        if (item.type === "folder") walk(item.items);
        else if (item.type === "playlist") found.push({ uri: item.uri, name: item.name ?? "", own: Boolean(item.isOwnedBySelf), total: item.totalLength ?? 0, songs: null });
      }
    };
    walk(root?.items);
    playlists = found;
    return found;
  };
  const readPlaylist = async (list) => {
    if (list.songs) return list.songs;
    const songs = [];
    for (let offset = 0; ; offset += 500) {
      const page = await S.Platform.PlaylistAPI.getContents(list.uri, { limit: 500, offset });
      const items = page?.items ?? [];
      for (const item of items) {
        if (!trackId(item.uri)) continue;
        noteRelease(item);
        songs.push({ uri: item.uri, name: item.name ?? "", artists: (item.artists ?? []).map((artist) => artist.name).join(", "), ms: item.duration?.milliseconds ?? 0, year: item.addedAt ? new Date(item.addedAt).getFullYear() : 0 });
      }
      if (items.length < 500) break;
    }
    list.songs = songs;
    wantSongs(songs.map((song) => song.uri), false);
    return songs;
  };
  const readSeveral = async (lists) => {
    const queue = lists.filter((list) => !list.songs);
    await Promise.all(
      Array.from({ length: 4 }, async () => {
        while (queue.length) await readPlaylist(queue.shift()).catch(() => {});
      }),
    );
  };
  let ownReading = null;
  const readOwn = () => (ownReading ??= loadPlaylists().then((lists) => readSeveral(lists.filter((list) => list.own))));

  // Does the command end with "in <somewhere>"? Returns the rest of the words and where to look.
  const readScope = async (args) => {
    for (let i = args.length - 2; i >= 0; i -= 1) {
      if (args[i].toLowerCase() !== "in") continue;
      const place = args.slice(i + 1).join(" ").toLowerCase().replace(/^(my|the) /, "").replace(/ playlist$/, "");
      if (/^(liked|liked songs|likes)$/.test(place)) return { args: args.slice(0, i), scope: { liked: true } };
      if (/^(library|everything|all playlists|every playlist)$/.test(place)) return { args: args.slice(0, i), scope: { all: true } };
      const lists = await loadPlaylists().catch(() => []);
      const named = (test) => lists.find((list) => test(list.name.toLowerCase()));
      const list = named((name) => name === place) ?? named((name) => name.replace(/^(my|the) /, "") === place) ?? named((name) => name.startsWith(place)) ?? named((name) => name.includes(place));
      if (list) return { args: args.slice(0, i), scope: { list } };
    }
    return { args, scope: null };
  };

  // The songs a command looks through, and what to call them: "of your songs", "songs in House", "liked songs".
  const songsFor = async (scope) => {
    const liked = await loadLibrary();
    let songs = liked;
    let noun = "liked songs";
    if (scope?.list) {
      songs = await readPlaylist(scope.list);
      noun = `songs in ${scope.list.name}`;
    } else if (!scope?.liked) {
      const lists = await loadPlaylists().catch(() => []);
      const wanted = lists.filter((list) => scope?.all || list.own);
      const unread = wanted.filter((list) => !list.songs).length;
      if (scope?.all) {
        if (unread) print(`reading ${unread} playlists...`, "dim");
        await readSeveral(wanted);
      } else {
        // Don't hold a command up for the background read: wait a few seconds at most.
        await Promise.race([readOwn(), nap(4000)]);
        const left = wanted.filter((list) => !list.songs).length;
        if (left) print(`still reading your playlists: ${wanted.length - left} of ${wanted.length} so far. Results will grow over the next few seconds.`, "dim");
      }
      const all = new Map(liked.map((song) => [song.uri, song]));
      for (const list of wanted) for (const song of list.songs ?? []) if (!all.has(song.uri)) all.set(song.uri, song);
      songs = [...all.values()];
      noun = scope?.all ? "songs in your library" : "of your songs";
    }
    const ready = songs.filter((song) => songFacts(song.uri) && songTags.has(trackId(song.uri))).length;
    if (ready < songs.length * 0.95) print(`still indexing: ${ready} of ${songs.length} songs have a tempo, key and tags so far. Results are partial for the next minute.`, "dim");
    return { songs, noun };
  };

  // Spotify's whole catalog, by title or artist. The query id changes with
  // Spotify versions, so it is read from the app's own search code each session.
  let searchQuery = null;
  const catalogSearch = async (words, limit = 20) => {
    const graph = S.GraphQL;
    let query = graph?.Definitions?.searchTracks;
    if (!query) {
      searchQuery ??= (/"searchTracks","query","([a-f0-9]{64})"/.exec(await (await fetch("/xpui-routes-search.js")).text()) ?? [])[1];
      if (!searchQuery) throw new Error("no search");
      query = { name: "searchTracks", operation: "query", sha256Hash: searchQuery, value: null };
    }
    const found = await graph.Request(query, { searchTerm: words, offset: 0, limit, numberOfTopResults: limit, includeAudiobooks: false, includePreReleases: false, includeAlbumPreReleases: false, includeAuthors: false, includeEpisodeContentRatingsV2: false });
    return (found?.data?.searchV2?.tracksV2?.items ?? [])
      .map((entry) => entry.item?.data)
      .filter((track) => trackId(track?.uri))
      .map((track) => ({ uri: track.uri, name: track.name ?? "", artists: (track.artists?.items ?? []).map((artist) => artist.profile?.name).join(", "), ms: track.duration?.totalMilliseconds ?? 0 }));
  };
  // Tempos, keys and tags for songs just found: asked for now, waited on briefly.
  const learnSongs = async (songs) => {
    wantSongs(songs.map((song) => song.uri), true);
    for (let tries = 0; tries < 25 && songs.some((song) => !songTags.has(trackId(song.uri)) && !indexMisses.has(trackId(song.uri))); tries += 1) await nap(100);
  };

  // What undo would reverse: the last play or add. { done: what to say, run }
  let undoPlan = null;
  const queuedNow = () => upcoming().filter((next) => next.provider === "queue");
  const settle = async (done) => {
    for (const until = Date.now() + 3000; !done() && Date.now() < until; ) await nap(100);
    return done();
  };
  // Spotify's player sometimes never answers a command it has already carried out
  // (a jump to a song that isn't where it expected). Wait a few seconds at most.
  const within = (command, ms = 4000) => Promise.race([Promise.resolve(command).catch(() => null), nap(ms)]);
  // Go back to where the music was: the playlist or album, the song, the place in it,
  // paused or not, and the queue. A song that was playing from the queue goes back
  // through the queue, since it has no place of its own in the playlist.
  const whereItWas = () => {
    const now = state();
    // A song from the queue, or one Spotify added after the playlist ran out, has no place in the playlist.
    const fromQueue = Boolean(now.item) && now.item.provider !== "context";
    const place = fromQueue ? (now.nextItems ?? []).find((next) => next.provider === "context") : now.item;
    return {
      ctx: now.context?.uri,
      uri: now.item?.uri,
      fromQueue,
      place: place ? { uri: place.uri, uid: place.uid } : null,
      at: (now.positionAsOfTimestamp ?? 0) + (now.isPaused ? 0 : Date.now() - (now.timestamp ?? Date.now())),
      paused: now.isPaused !== false,
      shuffle: Boolean(now.shuffle),
      queued: queuedNow().map((next) => next.uri),
    };
  };
  const goBack = async (was) => {
    const player = S.Platform.PlayerAPI;
    if (was.shuffle !== Boolean(state().shuffle)) await within(player.setShuffle(was.shuffle));
    const at = Math.max(0, Math.floor(was.at));
    if (was.ctx) {
      await within(player.play({ uri: was.ctx }, { featureIdentifier: "playlist", referrerIdentifier: "other" }, was.place ? { skipTo: was.place, ...(was.fromQueue ? {} : { seekTo: at }) } : {}));
      await settle(() => state().context?.uri === was.ctx);
    }
    if ((was.fromQueue || !was.ctx || !was.place) && trackId(was.uri)) {
      // Spotify drops a queue change sent while it is settling from a jump: wait, send, check, and try again.
      let back = null;
      for (let attempt = 0; attempt < 3 && !back; attempt += 1) {
        await nap(700);
        await within(player.addToQueue([{ uri: was.uri }]));
        back = await settle(() => queuedNow().find((next) => next.uri === was.uri));
      }
      if (back) {
        await within(player.skipTo({ uid: back.uid, uri: back.uri }));
        await settle(() => state().item?.uri === was.uri);
        await within(player.seekTo(at));
      }
    }
    if (was.paused) await within(player.pause());
    // The old queue goes back last. Spotify drops a queue change sent while it is
    // still settling from a jump, so wait, check it took, and send it again if not.
    const missing = () => was.queued.filter((uri) => !queuedNow().some((next) => next.uri === uri));
    for (let attempt = 0; attempt < 3 && missing().length; attempt += 1) {
      await nap(700);
      await within(player.addToQueue(missing().map((uri) => ({ uri }))));
      await settle(() => !missing().length);
    }
  };

  // Which of the words name a genre or mood? The longest phrase wins, so
  // "deep house" is one tag, not "deep" and "house". A tag also covers its
  // kin: "techno" matches songs tagged "minimal techno". Words that name no
  // tag are left to match titles and artists. An artist's exact name is never
  // read as tags, so "beach house" finds the band.
  //
  // Occasions aren't tags, but they point at some: "party" means songs tagged
  // club, dance or pump up. Only the tags this library has are used.
  const OCCASIONS = {
    party: ["club", "dance", "pump up"],
    workout: ["pump up", "energetic"],
    gym: ["pump up", "energetic"],
    running: ["pump up", "energetic"],
    hype: ["pump up", "aggressive"],
    driving: ["upbeat", "energetic"],
    study: ["calm", "chill"],
    focus: ["calm", "chill"],
    work: ["calm", "chill"],
    sleep: ["tranquil", "soothing", "peaceful"],
    relax: ["relaxing", "mellow"],
    dinner: ["lounge", "smooth", "classy"],
  };
  //
  // "psychedelic rock or reggae or dub" is one choice: a song fits if it
  // carries any of them. That is how a vibe that spans genres is searched.
  const readTags = (words, songs) => {
    if (words.includes("or")) {
      const choices = words.join(" ").split(/\s+or\s+|^or\s+|\s+or$/).filter(Boolean).map((choice) => readTags(choice.split(" "), songs)).filter((choice) => choice.tags.length && !choice.rest.length);
      if (choices.length) {
        const tags = choices.flatMap((choice) => choice.tags);
        return { tags: [{ name: tags.map((tag) => tag.name).join(" or "), word: words.join(" "), numbers: new Set(tags.flatMap((tag) => [...tag.numbers])) }], rest: [] };
      }
    }
    const phrase = words.join(" ");
    if (!words.length || songs.some((song) => song.artists.toLowerCase().split(", ").includes(phrase))) return { tags: [], rest: words };
    const tags = [];
    const rest = [];
    for (let i = 0; i < words.length; ) {
      let size = 0;
      for (let n = Math.min(4, words.length - i); n > 0 && !size; n -= 1) if (tagNumber.has(words.slice(i, i + n).join(" "))) size = n;
      if (size) {
        const name = words.slice(i, i + size).join(" ");
        const kin = new RegExp(`(^| )${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}( |$)`);
        tags.push({ name, word: name, numbers: new Set(tagNames.flatMap((tag, number) => (kin.test(tag[0]) ? [number] : []))) });
        i += size;
      } else {
        const stands = (OCCASIONS[words[i]] ?? []).filter((tag) => tagNumber.has(tag));
        if (stands.length) tags.push({ name: `${words[i]} (${stands.join(", ").replace(/, ([^,]*)$/, " or $1")})`, word: words[i], numbers: new Set(stands.map((tag) => tagNumber.get(tag))) });
        else rest.push(words[i]);
        i += 1;
      }
    }
    return { tags, rest };
  };
  // A word that is neither a tag nor an occasion, like "beach" or "villain"
  // or a genre this library lacks, goes to the local model with one small
  // question: which two to four of this library's tags fit it? The answer
  // works as one choice, like "chill or mellow". Null without a model.
  const vibes = new Map();
  const vibeTags = async (vibe, songs) => {
    if (vibes.has(vibe)) return vibes.get(vibe);
    try {
      const who = await answerer();
      if (!who.model) return null;
      const names = commonTags(songs).filter((tag) => tag[1] !== "o" && tag[2] >= 5).slice(0, 180).map((tag) => tag[0]);
      const reply = await think(
        who,
        [
          { role: "system", content: 'You match a vibe, scene, occasion or music style to tags. From the tag list, choose the two to four tags whose music fits it best, copied exactly. For a genre that is not in the list, choose the nearest genres that are. Prefer specific tags over broad ones like electronic. If the text is not a vibe, scene, occasion or music style (a misspelled name, a person, nonsense), answer with an empty list. Answer with JSON only, in this shape: {"tags": ["..."]}.' },
          { role: "user", content: `Tag list: ${names.join(", ")}.\nMatch this: ${vibe}` },
        ],
        { type: "object", properties: { tags: { type: "array", items: { type: "string" } } }, required: ["tags"] },
        AbortSignal.timeout(30000),
      );
      const picked = [...new Set((reply.tags ?? []).map((tag) => String(tag).toLowerCase()).filter((tag) => names.includes(tag)))].slice(0, 4);
      const tag = picked.length ? { name: `${vibe} (${picked.join(", ").replace(/, ([^,]*)$/, " or $1")})`, word: vibe, numbers: new Set(picked.map((name) => tagNumber.get(name))) } : null;
      vibes.set(vibe, tag);
      return tag;
    } catch {
      return null;
    }
  };

  // How strongly a song carries a tag, 0 to 1.
  const tagWeight = (uri, tag) => {
    const pairs = songTags.get(trackId(uri)) ?? [];
    let best = 0;
    for (let i = 0; i < pairs.length; i += 2) if (tag.numbers.has(pairs[i]) && pairs[i + 1] > best) best = pairs[i + 1];
    return best / 100;
  };
  // The commonest tags across Liked Songs: [[name, kind, songs], ...]
  const commonTags = (songs) => {
    const counts = new Map();
    for (const song of songs) for (const tag of tagsOf(song.uri)) if (tag.weight >= 0.5) counts.set(tag.name, (counts.get(tag.name) ?? 0) + 1);
    return [...counts].map(([name, count]) => [name, tagNames[tagNumber.get(name)][1], count]).sort((a, b) => b[2] - a[2]);
  };

  // The song a command is about: one named from Liked Songs, or the one playing.
  const songNamed = async (words, songs) => {
    if (!words.length) {
      const item = state().item;
      return trackId(item?.uri) ? { uri: item.uri, name: item.name ?? "", artists: (item.artists ?? []).map((artist) => artist.name).join(", ") } : null;
    }
    // "mi combi by ollie bc": the title, then the artist. An exact title wins.
    const [title, artist] = words.join(" ").split(/ by /);
    const fits = (song) => !artist || song.artists.toLowerCase().includes(artist);
    const mine = songs.find((song) => song.name.toLowerCase() === title && fits(song)) ?? songs.find((song) => song.name.toLowerCase().includes(title) && fits(song)) ?? songs.find((song) => words.every((word) => `${song.name} ${song.artists}`.toLowerCase().includes(word)));
    if (mine) return mine;
    // Not one of yours: take Spotify's top result for the name.
    const [hit] = await catalogSearch(words.join(" "), 1).catch(() => []);
    if (hit) await learnSongs([hit]);
    return hit ?? null;
  };

  // How far apart two tempos are, with half and double time folded together.
  const tempoApart = (a, b) => {
    const octaves = Math.abs(Math.log2(b / a)) % 1;
    return 2 ** Math.min(octaves, 1 - octaves) - 1;
  };

  // ---- Sets ----
  // A set is a run of Liked Songs for a given length whose tempo follows a
  // shape, each song chosen to mix with the one before it. The shape is a
  // tempo curve relative to where the set starts: the playing song, or a
  // random liked song when nothing is playing. A little chance in the choice
  // means the same command gives a different set each time.
  const SHAPES = {
    flat: () => 1,
    up: (x) => 1 + 0.12 * x,
    down: (x) => 1 - 0.1 * x,
    peak: (x) => (x < 0.7 ? 1 + 0.1 * (x / 0.7) : 1.1 - 0.07 * ((x - 0.7) / 0.3)), // Up 10% by the 70% mark, then easing off.
  };

  const buildSet = (songs, minutes, shape, start) => {
    const pool = songs.filter((song) => {
      const facts = songFacts(song.uri);
      return facts?.[0] && facts[1] && song.ms > 90000 && song.ms < 540000 && song.uri !== start?.uri;
    });
    if (pool.length < 20) return null;
    const length = minutes * 60000;
    const set = [];
    const used = new Set();
    let elapsed = 0;
    let last = start?.facts;
    if (!last) {
      const seed = pool[Math.floor(Math.random() * pool.length)];
      set.push(seed);
      used.add(seed.uri);
      elapsed = seed.ms;
      last = songFacts(seed.uri);
    }
    const base = last[0];
    while (elapsed < length) {
      const target = base * SHAPES[shape](elapsed / length);
      const recent = set.slice(-3).map((song) => song.artists);
      // Two songs running in one key is enough; a third costs extra, so the set moves round the wheel.
      const stuck = set.length > 1 && songFacts(set.at(-2).uri)[1] === last[1] ? last[1] : "";
      let best = null;
      let bestScore = Infinity;
      for (const song of pool) {
        if (used.has(song.uri)) continue;
        const facts = songFacts(song.uri);
        const score = transition(last, facts).cost + tempoApart(target, facts[0]) / 0.03 + (recent.includes(song.artists) ? 2 : 0) + (facts[1] === stuck ? 0.8 : 0) + Math.random() * 0.4;
        if (score < bestScore) {
          best = song;
          bestScore = score;
        }
      }
      if (!best || (set.length && elapsed + best.ms / 2 > length)) break; // Stop rather than run more than half a song over.
      set.push(best);
      used.add(best.uri);
      elapsed += best.ms;
      last = songFacts(best.uri);
    }
    return { songs: set, ms: elapsed, base };
  };

  // ---- DJ: a brief becomes a planned, mixed set ----
  //
  // dj <brief> does what a DJ does before and during a set. The model reads
  // the brief and writes a plan: phases, each with genres, a tempo range and
  // a blend length. Code picks songs that fit each phase and mix into each
  // other, puts them in a playlist, and writes a transition for every pair:
  // where to leave one song, where to enter the next, and for how many bars.
  // Spotify's own mixing engine plays them. Each transition starts from
  // Spotify's suggestion (it can hear the songs, nothing here can) and is
  // lengthened or shortened by whole bars, so beats and phrases stay lined up.
  const DJ_LIST = "AI DJ (working set)";
  const DJ_BARS = { long: 16, medium: 8, quick: 4 };
  const DJ_PLAN = {
    type: "object",
    properties: {
      name: { type: "string" },
      minutes: { type: "number" },
      phases: {
        type: "array",
        items: {
          type: "object",
          properties: { part: { type: "number" }, tags: { type: "array", items: { type: "string" }, minItems: 1, maxItems: 3 }, from_bpm: { type: "number" }, to_bpm: { type: "number" }, blend: { type: "string", enum: ["long", "medium", "quick"] } },
          required: ["part", "tags", "from_bpm", "to_bpm", "blend"],
        },
        minItems: 2,
        maxItems: 4,
      },
    },
    required: ["name", "minutes", "phases"],
  };
  const DJ_GUIDE = [
    'You plan DJ sets. Turn the brief into a plan. Answer with JSON only, in this shape: {"name": "...", "minutes": 60, "phases": [{"part": 0.3, "tags": ["deep house"], "from_bpm": 118, "to_bpm": 122, "blend": "long"}]}.',
    "name: two to four words for the set.",
    "minutes: the length the brief asks for, or 60.",
    "phases: two to four, in the order they play. part is each phase's share of the set, and the parts add up to 1.",
    "tags: one, two or at most three names copied exactly from the tag list. Never more than three. A song fits the phase if it carries any of them. Pick the genres or moods the brief wants at that point of the set.",
    "from_bpm and to_bpm: the tempo at the start and the end of the phase. Use tempos that are normal for those genres. Tempo moves gradually: each phase starts within 6 BPM of where the one before it ended.",
    "blend: how songs run into each other in that phase. long for deep, smooth or warm-up music, medium for most music, quick for high-energy peaks.",
    "If the brief doesn't say how the set should move, start easy, build to a peak around two thirds in, and ease off a little at the end.",
  ].join("\n");

  // The plan for a brief. With no model connected, a plain one: the genres in the brief, tempo rising then easing.
  const planSet = async (brief, songs) => {
    const minutes = Math.min(240, Math.max(15, Number((/(\d{2,3})\s*(?:m|min|mins|minutes)\b/i.exec(brief) ?? /\b(\d{2,3})\b/.exec(brief) ?? [])[1]) || 60));
    let plan = null;
    try {
      const who = await answerer();
      if (who.model) {
        const known = commonTags(songs).filter((tag) => tag[1] !== "o" && tag[2] >= 8).slice(0, 160).map((tag) => tag[0]).join(", ");
        const item = state().item;
        const facts = songFacts(item?.uri);
        plan = await think(who, [{ role: "system", content: DJ_GUIDE }, { role: "user", content: `Tag list: ${known}.\nPlaying now: ${item ? `${item.name}${facts ? `, ${Math.round(facts[0])} BPM` : ""}` : "nothing"}.\nBrief: ${brief}` }], DJ_PLAN, AbortSignal.timeout(60000));
      }
    } catch {}
    const words = brief.toLowerCase().replace(/[^a-z0-9&' -]/g, " ").split(/\s+/).filter(Boolean);
    if (!plan?.phases?.length) {
      // No model: use whatever genre words the brief has, and the middle of their tempo range.
      const { tags } = readTags(words.filter((word) => !/^\d+$/.test(word)), songs);
      const tempos = songs.filter((song) => tags.every((tag) => tagWeight(song.uri, tag) > 0)).map((song) => songFacts(song.uri)?.[0]).filter((bpm) => bpm > 80 && bpm < 180).sort((a, b) => a - b);
      const at = (share) => Math.round(tempos[Math.floor(tempos.length * share)] ?? 122);
      const names = tags.map((tag) => tag.word);
      plan = { name: names.join(" ") || "Mixed set", minutes, phases: [{ part: 0.3, tags: names, from_bpm: at(0.3), to_bpm: at(0.45), blend: "long" }, { part: 0.45, tags: names, from_bpm: at(0.45), to_bpm: at(0.7), blend: "medium" }, { part: 0.25, tags: names, from_bpm: at(0.7), to_bpm: at(0.55), blend: "medium" }] };
    }
    // Keep only what can be used: real tags, sane numbers, parts that add up to 1.
    const phases = plan.phases.slice(0, 5).map((phase) => {
      const names = (Array.isArray(phase.tags) ? phase.tags : []).map((tag) => String(tag).toLowerCase()).filter((tag) => tagNumber.has(tag) || OCCASIONS[tag]).slice(0, 3);
      const read = names.length ? readTags(names.join(" or ").split(" "), songs).tags : [];
      const from = Math.min(200, Math.max(60, Number(phase.from_bpm) || 120));
      return { part: Math.max(0.05, Number(phase.part) || 0.3), names, tags: read, from, to: Math.min(200, Math.max(60, Number(phase.to_bpm) || from)), blend: DJ_BARS[phase.blend] ? phase.blend : "medium" };
    });
    const whole = phases.reduce((sum, phase) => sum + phase.part, 0);
    for (const phase of phases) phase.part /= whole;
    return { name: String(plan.name || "Mixed set").slice(0, 40), minutes: Math.min(240, Math.max(15, Number(plan.minutes) || minutes)), phases };
  };

  // Songs for the plan, phase by phase: each one fits the phase's genres, sits near the
  // tempo the phase has reached, and mixes into the one before it.
  const pickSet = (plan, songs) => {
    const length = plan.minutes * 60000;
    const set = [];
    const used = new Set();
    let elapsed = 0;
    let last = null;
    let begins = 0;
    for (const phase of plan.phases) {
      const ends = begins + phase.part * length;
      const pool = songs.filter((song) => {
        const facts = songFacts(song.uri);
        return facts?.[0] && facts[1] && song.ms > 90000 && song.ms < 600000 && (!phase.tags.length || phase.tags.some((tag) => tagWeight(song.uri, tag) > 0));
      });
      phase.pool = pool.length;
      phase.first = set.length;
      while (elapsed < ends) {
        const target = phase.from + (phase.to - phase.from) * Math.min(1, Math.max(0, (elapsed - begins) / (ends - begins)));
        const recent = set.slice(-4).map((song) => song.artists);
        const stuck = set.length > 1 && songFacts(set.at(-2).uri)[1] === last?.[1] ? last[1] : "";
        let best = null;
        let bestScore = Infinity;
        for (const song of pool) {
          if (used.has(song.uri)) continue;
          const facts = songFacts(song.uri);
          const off = Math.abs(facts[0] - target) / target; // The real tempo, not its half or double: a set stays in one tempo range.
          const fit = phase.tags.length ? Math.max(...phase.tags.map((tag) => tagWeight(song.uri, tag))) : 0.5;
          const score = (last ? transition(last, facts).cost : 0) + Math.min(off / 0.03, 8) + (recent.includes(song.artists) ? 2 : 0) + (facts[1] === stuck ? 0.8 : 0) - fit + Math.random() * 0.4;
          if (score < bestScore) {
            best = song;
            bestScore = score;
          }
        }
        if (!best || (set.length && elapsed + best.ms / 2 > length)) break;
        set.push({ ...best, blend: phase.blend });
        used.add(best.uri);
        elapsed += best.ms;
        last = songFacts(best.uri);
      }
      begins = ends;
    }
    return { songs: set, ms: elapsed };
  };

  // The transition to write for a pair, or null to leave Spotify's own. Spotify's
  // suggestion fixes where the next song enters and where the blend ends; a longer
  // blend starts earlier in the outgoing song, by whole bars.
  const planBlend = (auto, blend, grade, longest) => {
    const overlap = auto?.overlap;
    if (!overlap?.isBeatmatched || !overlap.bpmA || !overlap.durationMs) return null;
    const bar = 240000 / overlap.bpmA;
    const was = Math.max(1, Math.round(overlap.durationMs / bar));
    // Spotify's own length is the guide. A blend of 2 bars or less means it heard a reason
    // to cut quickly, so that stays. Otherwise a blend can halve, or double at most.
    if (was <= 2) return null;
    let bars = Math.max(Math.ceil(was / 2), Math.min(was * 2, grade === "rough" ? 4 : DJ_BARS[blend] ?? 8));
    while (bars > 4 && bars * bar > longest - 500) bars /= 2;
    if (bars === was) return null;
    const starts = Math.round(overlap.startAMs - (bars - was) * bar);
    if (starts < 20000) return null;
    const custom = JSON.parse(JSON.stringify(auto));
    Object.assign(custom.overlap, { startAMs: starts, durationMs: Math.round(bars * bar), durationBars: bars });
    return custom;
  };

  // The set as a playlist of its own, reused each time, with Mix on and a transition written for each pair.
  // choose(i, auto, items, longest), when given, decides each pair's transition instead of planBlend.
  const mixPlaylist = async (songs, say, choose) => {
    const mixer = S.Platform.PlaylistMixingAPI;
    const lists = await loadPlaylists();
    let list = lists.find((entry) => entry.own && entry.name === DJ_LIST);
    if (list) {
      const old = (await S.Platform.PlaylistAPI.getContents(list.uri, { limit: 1000, offset: 0 })).items ?? [];
      if (old.length) await S.Platform.PlaylistAPI.remove(list.uri, old.map((item) => ({ uri: item.uri, uid: item.uid })));
    } else {
      list = { uri: await S.Platform.RootlistAPI.createPlaylist(DJ_LIST, { before: "start" }), name: DJ_LIST, own: true, total: 0, songs: null };
      if (!list.uri) throw new Error("no playlist");
      lists.push(list);
    }
    list.songs = null;
    list.total = songs.length;
    await S.Platform.PlaylistAPI.add(list.uri, songs.map((song) => song.uri), { after: "end" });
    let items = [];
    await nap(600); // Give Spotify a moment before reading the playlist back.
    for (let tries = 0; tries < 30; tries += 1) {
      items = (await S.Platform.PlaylistAPI.getContents(list.uri, { limit: 1000, offset: 0 })).items ?? [];
      if (items.length === songs.length) break;
      await nap(200);
    }
    let written = 0;
    const blends = [];
    try {
      await mixer.setMixState(list.uri, true);
      const longest = (await mixer.getMaxTransitionLength?.()) ?? 35000;
      say(`writing ${items.length - 1} transitions...`);
      for (let i = 0; i + 1 < items.length; i += 1) {
        const ids = { trackAUid: items[i].uid, trackBUid: items[i + 1].uid };
        const auto = await mixer.getAutoTransitionForTrackPair(items[i].uri, items[i + 1].uri, ids).catch(() => null);
        const grade = transition(songFacts(items[i].uri), songFacts(items[i + 1].uri)).grade;
        const custom = choose ? await choose(i, auto, items, longest) : planBlend(auto, songs[i].blend, grade, longest);
        if (custom) {
          await mixer.setTransitionForTrack(list.uri, items[i].uid, custom, { previousTransition: { type: "auto", transition: auto } });
          written += 1;
        }
        const used = (custom ?? auto)?.overlap;
        blends.push(used?.durationMs ? { bars: used.durationBars || Math.round(used.durationMs / (240000 / (used.bpmA || 120))), beatmatched: Boolean(used.isBeatmatched) } : null);
      }
    } catch {
      say("Spotify wouldn't take custom transitions for this set, so it plays with Spotify's own");
    }
    return { list, items, written, blends };
  };

  // The set's tempo as a row of bars, lowest to highest.
  const tempoChart = (set) => {
    const ratios = set.songs.map((song) => {
      const octaves = Math.log2(songFacts(song.uri)[0] / set.base);
      return 2 ** (octaves - Math.round(octaves));
    });
    const low = Math.min(0.94, ...ratios);
    const high = Math.max(1.12, ...ratios);
    return ratios.map((ratio) => "▁▂▃▄▅▆▇█"[Math.min(7, Math.floor(((ratio - low) / (high - low)) * 8))]).join("");
  };

  // ---- Set files: a set planned somewhere else, played here ----
  //
  // An agent reads the exported library, plans a set and writes it as a file:
  // songs in order and, for each pair, what it wants (intent: where A should be
  // gone, where B should be by then, how many bars) and, if it had Spotify's
  // numbers, the exact transition (resolved). dj load puts the songs in the working
  // set playlist and writes each transition on a copy of Spotify's own for that
  // pair, then reads each one back. dj check reads the file and lists it.
  // Each pair carries an arm (custom, auto, or today's dj rule) and is logged, so
  // the listening log can tell which kind of transition a skip came after.

  // A file for the user to keep. A plain download link isn't known to work in
  // Spotify's page (UNSURE), but a save dialog does: Spicetify Marketplace saves
  // its backups this way. With no dialog, the clipboard is the fallback.
  // Call it from a click, since a save dialog needs one.
  const saveText = async (text, name) => {
    try {
      const file = await window.showSaveFilePicker({ suggestedName: name, types: [{ description: "JSON", accept: { "application/json": [".json"] } }] });
      const out = await file.createWritable();
      await out.write(text);
      await out.close();
      print(`saved ${file.name}`, "ok");
      return;
    } catch (error) {
      if (error?.name === "AbortError") return; // The dialog was closed.
    }
    try {
      await navigator.clipboard.writeText(text);
      print("couldn't open a save dialog, so it's on the clipboard. Paste it into a file", "ok");
    } catch {
      print("couldn't save it or copy it", "warn");
    }
  };

  // The library as one JSON file for an agent: a header, then one song per line, so it
  // can be read with grep or a few lines at a time.
  const libraryFile = async (scope) => {
    if (!scope) await readOwn().catch(() => {}); // Every owned playlist, not the first few seconds' worth.
    const { songs, noun } = await songsFor(scope);
    for (let tries = 0; tries < 50 && !releaseYears.size; tries += 1) await nap(100); // Release years arrive in the background.
    const lists = (await loadPlaylists().catch(() => [])).filter((list) => list.songs?.length && (scope?.list ? list === scope.list : scope?.all || list.own));
    const inLists = new Map();
    lists.forEach((list, n) => {
      for (const song of list.songs) inLists.set(song.uri, [...new Set([...(inLists.get(song.uri) ?? []), n])]);
    });
    const kinds = {};
    const counts = { songs: songs.length, tempo: 0, tags: 0, released: 0, features: 0 };
    const rows = songs.map((song) => {
      const row = { uri: song.uri, name: song.name, artists: song.artists };
      if (song.ms) row.seconds = Math.round(song.ms / 100) / 10;
      const facts = songFacts(song.uri);
      if (facts?.[0]) row.bpm = facts[0];
      if (facts?.[1]) row.key = facts[1];
      if (facts?.[0]) counts.tempo += 1;
      const tags = tagsOf(song.uri);
      if (tags.length) {
        row.tags = Object.fromEntries(tags.map((tag) => [tag.name, Math.round(tag.weight * 100)]));
        for (const tag of tags) kinds[tag.name] = { g: "genre", m: "mood" }[tag.kind] ?? "other";
        counts.tags += 1;
      }
      if (releasedIn(song.uri)) {
        row.released = releasedIn(song.uri);
        counts.released += 1;
      }
      if (song.year) row.added = song.year;
      if (inLists.has(song.uri)) row.lists = inLists.get(song.uri);
      const features = songFeatures(song.uri);
      if (features) {
        row.features = features;
        counts.features += 1;
      }
      return row;
    });
    const head = {
      format: "spotify-mod-library",
      version: 1,
      exportId: `library-${Date.now().toString(36)}`, // A set file copies this, so a set can be traced to the library it was planned from.
      exported: new Date().toISOString(),
      about: "One song per line. seconds: length. bpm and key (Camelot) are Spotify's. tags: Spotify's genre and mood tags, weight 0 to 100, kinds in tagKinds. released: release year. added: the year it was liked or added to a playlist. lists: numbers in playlists. features, for songs analysed so far, all read off loudness: intro and outro in seconds and bars (before the song first holds its full level, and after it last does), lift (seconds, where the level jumps most, 0 for none), energy (16 equal slices, 9 the song's loudest, one less per 1.5 dB under it), loudness (dB, whole song). A set file for dj load is format spotify-mod-set, version 1, and may use any song on Spotify, not only these.",
      counts,
      tagKinds: kinds,
      playlists: lists.map((list) => ({ name: list.name, uri: list.uri, songs: list.songs.length })),
    };
    const text = `${JSON.stringify(head).slice(0, -1)},"songs":[\n${rows.map((row) => JSON.stringify(row)).join(",\n")}\n]}\n`;
    return { text, counts, noun };
  };

  const songFeatures = (uri) => songShape(uri) ?? null; // Intro, outro, lift and energy, for songs analysed so far.

  // checkSet: begin
  // What's wrong with a set file, in plain words. Problems stop a load; warnings don't
  // (a pair with a warning usually falls back to Spotify's own). `about(uri)` may give
  // { seconds, bpm } for a song, which turns on the timing checks.
  const SET_TYPES = ["blend", "drop-entry", "fade", "cut"];
  const SET_ARMS = ["custom", "auto", "today"];
  const SET_KINDS = ["phrase", "intro", "outro", "drop", "breakdown", "time"];
  const SET_GAP = 60; // Seconds a song plays after its blend in has finished, before it can start blending out.
  const checkSet = (data, about = () => null) => {
    const problems = [];
    const warnings = [];
    if (typeof data === "string") {
      try {
        data = JSON.parse(data);
      } catch (error) {
        return { set: null, problems: [`it isn't JSON (${String(error.message).slice(0, 80)})`], warnings };
      }
    }
    if (!data || typeof data !== "object" || Array.isArray(data)) return { set: null, problems: ["a set file is one JSON object"], warnings };
    const text = (value) => typeof value === "string" && value.trim() !== "";
    const number = (value) => typeof value === "number" && Number.isFinite(value);
    const fields = (object, allowed, where) => {
      const unknown = Object.keys(object).filter((key) => !allowed.includes(key));
      if (unknown.length) problems.push(`${where}: unknown field ${unknown.map((key) => `"${key}"`).join(", ")}. Fields are ${allowed.join(", ")}`);
    };
    if (data.format !== "spotify-mod-set") problems.push('format must be "spotify-mod-set"');
    if (data.version !== 1) problems.push(`version must be 1 (this file says ${JSON.stringify(data.version)})`);
    if (!text(data.name)) problems.push("name is missing");
    if (!text(data.setId)) problems.push("setId is missing. Any unique text works, such as the date and the persona: 2026-11-19-marlowe-1");
    for (const field of ["brief", "gig", "dj", "notes", "created", "exportId", "featuresVersion"]) if (data[field] !== undefined && typeof data[field] !== "string") problems.push(`${field} must be text`);
    if (text(data.created) && Number.isNaN(Date.parse(data.created))) warnings.push(`created isn't a date: ${data.created}`);
    const songs = Array.isArray(data.songs) ? data.songs : [];
    if (!Array.isArray(data.songs)) problems.push("songs must be a list");
    if (data.audition !== undefined && !(Array.isArray(data.audition) && data.audition.every((n) => Number.isInteger(n) && n >= 1 && n < songs.length))) problems.push(`audition must be a list of transition numbers, 1 to ${Math.max(1, songs.length - 1)}`);
    else if (songs.length < 2) problems.push("songs needs at least two songs");
    else if (songs.length > 300) problems.push(`a set holds 300 songs at most (this one has ${songs.length})`);
    const seen = new Map();
    songs.forEach((song, i) => {
      const where = `song ${i + 1}`;
      if (!song || typeof song !== "object" || Array.isArray(song)) {
        problems.push(`${where} isn't an object`);
        return;
      }
      if (!/^spotify:track:[A-Za-z0-9]{22}$/.test(song.uri ?? "")) problems.push(`${where}: uri must be spotify:track: followed by the 22 letters and digits of the track id (got ${JSON.stringify(song.uri ?? null).slice(0, 60)})`);
      if (!text(song.name)) problems.push(`${where}: name is missing`);
      if (song.artists !== undefined && typeof song.artists !== "string") problems.push(`${where}: artists must be text, names joined with ", "`);
      if (song.reason !== undefined && typeof song.reason !== "string") problems.push(`${where}: reason must be text`);
      if (song.alternates !== undefined && !Array.isArray(song.alternates)) problems.push(`${where}: alternates must be a list of songs`);
      for (const field of ["seconds", "bpm"]) if (song[field] !== undefined && !(number(song[field]) && song[field] > 0)) problems.push(`${where}: ${field} must be a positive number`);
      if (seen.has(song.uri)) warnings.push(`${where} is the same song as song ${seen.get(song.uri) + 1}`);
      else seen.set(song.uri, i);
    });
    const steps = data.transitions ?? [];
    if (!Array.isArray(steps)) problems.push("transitions must be a list");
    else if (songs.length > 1 && steps.length > songs.length - 1) problems.push(`there are ${steps.length} transitions for ${songs.length - 1} pairs of songs. transitions[0] joins song 1 to song 2`);
    else if (songs.length > 1 && steps.length < songs.length - 1) warnings.push(`the last ${songs.length - 1 - steps.length} pairs have no transition, so Spotify mixes them its own way`);
    let landed = 0; // Where the current song is, in seconds, when the blend into it has finished.
    (Array.isArray(steps) ? steps : []).forEach((step, i) => {
      const where = `transition ${i + 1} (song ${i + 1} into ${i + 2})`;
      const a = songs[i];
      const b = songs[i + 1];
      const arrived = landed;
      landed = 0;
      if (step === null) return;
      if (typeof step !== "object" || Array.isArray(step)) {
        problems.push(`${where} must be an object, or null for Spotify's own`);
        return;
      }
      fields(step, ["from", "to", "arm", "intent", "resolved", "note"], where);
      if (step.from !== undefined && step.from !== a?.uri) problems.push(`${where}: from is ${step.from}, but song ${i + 1} is ${a?.uri}. Is a song missing or out of order?`);
      if (step.to !== undefined && step.to !== b?.uri) problems.push(`${where}: to is ${step.to}, but song ${i + 2} is ${b?.uri}. Is a song missing or out of order?`);
      if (step.note !== undefined && typeof step.note !== "string") problems.push(`${where}: note must be text`);
      const arm = step.arm ?? "custom";
      if (!SET_ARMS.includes(arm)) problems.push(`${where}: arm must be ${SET_ARMS.join(", ")}`);
      const intent = step.intent;
      const resolved = step.resolved;
      if (arm === "custom" && !intent && !resolved) problems.push(`${where}: a custom transition needs intent, resolved, or both`);
      if (intent !== undefined) {
        if (!intent || typeof intent !== "object") problems.push(`${where}: intent must be an object`);
        else {
          fields(intent, ["type", "bars", "leaveA", "landB", "tolerance"], `${where} intent`);
          if (!SET_TYPES.includes(intent.type)) problems.push(`${where}: intent.type must be ${SET_TYPES.join(", ")} (got ${JSON.stringify(intent.type ?? null)})`);
          if (intent.type !== "cut" && !(Number.isInteger(intent.bars) && intent.bars >= 1 && intent.bars <= 64)) problems.push(`${where}: intent.bars must be a whole number from 1 to 64`);
          if (intent.tolerance !== undefined && !(number(intent.tolerance) && intent.tolerance >= 0)) problems.push(`${where}: intent.tolerance must be bars, 0 or more`);
          for (const [name, song] of [["leaveA", i + 1], ["landB", i + 2]]) {
            const point = intent[name];
            if (!point || typeof point !== "object" || !(number(point.at) && point.at >= 0)) problems.push(`${where}: intent.${name}.at must be the seconds into song ${song}, 0 or more`);
            else {
              fields(point, ["kind", "at"], `${where} intent.${name}`);
              if (point.kind !== undefined && !SET_KINDS.includes(point.kind)) problems.push(`${where}: intent.${name}.kind must be ${SET_KINDS.join(", ")}`);
            }
          }
        }
      }
      if (resolved !== undefined) {
        if (!resolved || typeof resolved !== "object") problems.push(`${where}: resolved must be an object`);
        else {
          fields(resolved, ["startAMs", "startBMs", "durationMs", "durationBars", "presetId", "source"], `${where} resolved`);
          for (const field of ["startAMs", "startBMs", "durationMs"]) if (!(number(resolved[field]) && resolved[field] >= 0)) problems.push(`${where}: resolved.${field} must be milliseconds, 0 or more`);
          if (resolved.durationBars !== undefined && !(Number.isInteger(resolved.durationBars) && resolved.durationBars >= 0)) problems.push(`${where}: resolved.durationBars must be a whole number`);
          if (resolved.presetId !== undefined && !(Number.isInteger(resolved.presetId) && resolved.presetId >= 1 && resolved.presetId <= 22)) problems.push(`${where}: resolved.presetId must be a preset from 1 to 22`);
          if (resolved.source !== undefined && !["candidate", "shifted", "auto"].includes(resolved.source)) problems.push(`${where}: resolved.source must be candidate, shifted or auto`);
          if (number(resolved.durationMs) && resolved.durationMs > 35000) warnings.push(`${where}: resolved.durationMs is over Spotify's longest blend (35000). The intent will be used, or Spotify's own`);
        }
      }
      if (arm !== "custom") return;
      // Timing, when the songs' lengths and tempos are known. Approximate: Spotify may run
      // song B a few percent faster or slower during a beatmatched blend.
      const facts = [about(a?.uri) ?? {}, about(b?.uri) ?? {}];
      const lengthA = a?.seconds ?? facts[0].seconds;
      const lengthB = b?.seconds ?? facts[1].seconds;
      const bpm = a?.bpm ?? facts[0].bpm;
      let span = null; // [starts in A, ends in A, starts in B, ends in B], seconds
      if (resolved && number(resolved.startAMs) && number(resolved.startBMs) && number(resolved.durationMs)) span = [resolved.startAMs / 1000, (resolved.startAMs + resolved.durationMs) / 1000, resolved.startBMs / 1000, (resolved.startBMs + resolved.durationMs) / 1000];
      else if (intent && bpm && number(intent.leaveA?.at) && number(intent.landB?.at)) {
        const bar = 240 / bpm;
        const cut = intent.type === "cut";
        const length = cut ? bar : Math.min(intent.bars ?? 0, Math.floor(34.5 / bar)) * bar;
        if (!cut && (intent.bars ?? 0) * bar > 35) warnings.push(`${where}: ${intent.bars} bars at ${Math.round(bpm)} BPM is ${Math.round(intent.bars * bar)} s, longer than Spotify's longest blend (35 s). It will be shortened to ${Math.floor(34.5 / bar)} bars, keeping where it ends`);
        const endA = intent.leaveA.at + (cut ? bar / 2 : 0);
        const endB = intent.landB.at + (cut ? bar / 2 : 0);
        span = [endA - length, endA, endB - length, endB];
      }
      if (!span) return;
      if (span[0] < 0 || span[2] < 0) warnings.push(`${where}: the transition would start before the beginning of a song. Spotify's own will play`);
      if (lengthA && span[1] > lengthA) warnings.push(`${where}: song ${i + 1} is ${Math.round(lengthA)} s long, but the transition runs to ${Math.round(span[1])} s. Spotify's own will play`);
      if (lengthB && span[3] > lengthB - 10) warnings.push(`${where}: song ${i + 2} would be at ${Math.round(span[3])} s when the transition ends, too near its end (${Math.round(lengthB)} s). Spotify's own will play`);
      if (span[0] < arrived + SET_GAP) warnings.push(`${where}: starts leaving song ${i + 1} at ${Math.round(span[0])} s, less than ${SET_GAP} s after the blend into it finished (about ${Math.round(arrived)} s). Spotify's own will play`);
      landed = span[3];
    });
    return { set: problems.length ? null : data, problems, warnings };
  };
  // checkSet: end

  // Spotify's preset ids (dev/NOTES.md, "Transition presets"): 11 to 15 are hard cuts at the
  // middle of the overlap. 7 is a smooth blend with the bass swapped halfway (my pick for a
  // blend when Spotify's own was a cut). Types: 1 fade, 2 cut, 3 and 4 the same, beatmatched.
  const SET_CUT = 11;
  const SET_BLEND = 7;
  const presetType = (id, beatmatched) => (id >= 11 && id <= 15 ? 2 : 1) + (beatmatched ? 2 : 0);

  // A transition for the pair, always on a copy of Spotify's own (`auto`), so the fields
  // Spotify checks when it reads a transition back (the songs, their playable versions,
  // their speeds) stay as Spotify set them. Only the points, the length and the preset change.
  // aMs and bMs are the songs' lengths, landed is where the blend into song A finished,
  // longest is Spotify's longest blend. Returns { custom, source, why }; custom is null
  // when Spotify's own should play.
  const resolveStep = (step, auto, aMs, bMs, landed, longest) => {
    const overlap = auto?.overlap;
    if (!overlap?.bpmA) return { custom: null, source: "auto", why: "Spotify has no transition for this pair" };
    const beatmatched = Boolean(overlap.isBeatmatched);
    const speed = beatmatched ? overlap.speedB || 1 : 1; // How fast song B runs during the blend.
    const fits = (startA, startB, length) => startA >= 0 && startB >= 0 && length > 0 && length <= longest && (!aMs || startA + length <= aMs) && (!bMs || startB + length * speed <= bMs - 10000);
    const make = (startA, startB, length, bars, preset, source) => {
      const custom = JSON.parse(JSON.stringify(auto));
      Object.assign(custom.overlap, { startAMs: Math.round(startA), startBMs: Math.round(startB), durationMs: Math.round(length), durationBars: beatmatched ? bars : 0 });
      custom.preset = { ...custom.preset, id: preset, type: presetType(preset, beatmatched) };
      return { custom, source, why: "" };
    };
    let why = "";
    // The exact transition, when the file has one and it still fits.
    const done = step.resolved;
    if (done) {
      const bars = done.durationBars ?? Math.round(done.durationMs / (240000 / overlap.bpmA));
      if (!fits(done.startAMs, done.startBMs, done.durationMs)) why = "its exact points don't fit the songs";
      else if (done.startAMs < landed + SET_GAP * 1000) why = "it leaves too soon after the blend into that song";
      else return make(done.startAMs, done.startBMs, done.durationMs, bars, done.presetId ?? auto.preset?.id ?? 1, done.source ?? "shifted");
    }
    const want = step.intent;
    if (!want) return { custom: null, source: "auto", why };
    const cut = want.type === "cut";
    if (!beatmatched && !cut && want.type !== "fade") return { custom: null, source: "auto", why: "Spotify doesn't beatmatch this pair, so only a cut or a fade can be written" };
    const bar = 240000 / overlap.bpmA;
    const barB = 240000 / (overlap.bpmB || overlap.bpmA);
    let bars = cut ? 1 : want.bars;
    const fit = Math.floor((longest - 500) / bar);
    if (fit < 1) return { custom: null, source: "auto", why: "a bar at this tempo is longer than Spotify's longest blend" };
    let shortened = false;
    if (bars > fit) {
      bars = fit; // The end stays where the file put it, so the phrase still lands; the start moves later.
      shortened = true;
    }
    const length = bars * bar;
    // The file names where each song is when the change is complete. A cut swaps at the middle of its overlap.
    const endA = want.leaveA.at * 1000 + (cut ? bar / 2 : 0);
    const endB = want.landB.at * 1000 + (cut ? (bar / 2) * speed : 0);
    let startA = endA - length;
    let startB = endB - length * speed;
    let source = "shifted";
    if (beatmatched) {
      // Spotify's own points sit on its beat grid. Move to the nearest grid point, by whole bars of each song.
      const stepsA = Math.round((startA - overlap.startAMs) / bar);
      const stepsB = Math.round((startB - overlap.startBMs) / barB);
      const snappedA = overlap.startAMs + stepsA * bar;
      const snappedB = overlap.startBMs + stepsB * barB;
      const room = (want.tolerance ?? 0.5) + 1e-9;
      if (Math.abs(snappedA - startA) > room * bar || Math.abs(snappedB - startB) > room * barB) return { custom: null, source: "auto", why: "it is further off Spotify's beat grid than its tolerance" };
      startA = snappedA;
      startB = snappedB;
      if (!stepsA && !stepsB) source = "candidate";
    }
    if (!fits(startA, startB, length)) return { custom: null, source: "auto", why: "its points fall outside the songs" };
    if (startA < landed + SET_GAP * 1000) return { custom: null, source: "auto", why: "it leaves too soon after the blend into that song" };
    const kept = auto.preset?.id;
    const preset = cut ? SET_CUT : kept && presetType(kept, false) === 1 ? kept : want.type === "fade" ? 1 : SET_BLEND;
    const made = make(startA, startB, length, bars, preset, source);
    made.why = shortened ? "shortened" : "";
    return made;
  };

  // What mixPlaylist calls for each pair while writing a loaded set. Notes every pair in report.pairs.
  const setWriter = (songs, report) => {
    let place = null; // For each playlist row, which song of the set it is.
    let landed = 0;
    return async (i, auto, items, longest) => {
      if (!place) {
        // Normally row i is song i. If Spotify left a song out, match the rest by uri.
        place = items.map((_, row) => row);
        if (items.length !== songs.length) {
          let at = 0;
          place = items.map((item) => {
            while (at < songs.length && songs[at].uri !== item.uri) at += 1;
            return at++;
          });
        }
      }
      const step = place[i + 1] === place[i] + 1 ? songs[place[i]]?.step : null;
      const arm = step ? step.arm ?? "custom" : "auto";
      const before = landed;
      const own = auto?.overlap;
      landed = own ? own.startBMs + own.durationMs * (own.isBeatmatched ? own.speedB || 1 : 1) : 0;
      const pair = { pairIndex: place[i], arm, row: i, source: "auto", why: "", want: null };
      report.pairs.push(pair);
      let custom = null;
      if (arm === "today") {
        // Today's dj rule, for comparison: Spotify's suggestion with the length changed.
        const blend = { 16: "long", 8: "medium", 4: "quick" }[step.intent?.bars] ?? "medium";
        custom = planBlend(auto, blend, transition(songFacts(items[i].uri), songFacts(items[i + 1].uri)).grade, longest);
        if (custom) pair.source = "today";
      } else if (arm === "custom") {
        const made = resolveStep(step, auto, items[i].duration?.milliseconds ?? 0, items[i + 1].duration?.milliseconds ?? 0, before, longest);
        custom = made.custom;
        pair.source = made.source;
        pair.why = made.why;
      }
      if (custom) {
        pair.want = custom.overlap ? { startAMs: custom.overlap.startAMs, startBMs: custom.overlap.startBMs, durationMs: custom.overlap.durationMs, durationBars: custom.overlap.durationBars, presetId: custom.preset?.id } : null;
        const used = custom.overlap;
        landed = used.startBMs + used.durationMs * (used.isBeatmatched ? used.speedB || 1 : 1);
      }
      return custom;
    };
  };

  // Read each written transition back from Spotify and compare. Every pair gets a status:
  // written, kept auto (nothing was written, Spotify's own plays), or failed (written but not stored as sent).
  const checkWrites = async (mixed, report) => {
    const mixer = S.Platform.PlaylistMixingAPI;
    for (const pair of report.pairs) {
      const a = mixed.items[pair.row];
      const b = mixed.items[pair.row + 1];
      if (!pair.want) {
        pair.status = "kept auto";
        const own = await mixer.getAutoTransitionForTrackPair(a.uri, b.uri, { trackAUid: a.uid, trackBUid: b.uid }).catch(() => null);
        pair.resolved = own?.overlap ? { startAMs: own.overlap.startAMs, startBMs: own.overlap.startBMs, durationMs: own.overlap.durationMs, durationBars: own.overlap.durationBars, presetId: own.preset?.id } : null;
        continue;
      }
      const stored = await mixer.getCustomTransitionForTrackPair(mixed.list.uri, a.uri, b.uri, { trackAUid: a.uid, trackBUid: b.uid }).catch(() => null);
      const got = stored?.overlap;
      const same = got && ["startAMs", "startBMs", "durationMs"].every((field) => Math.abs((got[field] ?? -1) - pair.want[field]) <= 1) && stored.preset?.id === pair.want.presetId;
      pair.status = same ? "written" : "failed";
      pair.resolved = pair.want;
    }
  };

  // Play the working set from its first second. The queue would cut in ahead of it,
  // and shuffle would undo its order, so both are set aside. undo brings it all back.
  const playWorkingSet = async (mixed, was) => {
    const player = S.Platform.PlayerAPI;
    if (was.queued.length) {
      await within(player.clearQueue());
      await settle(() => !queuedNow().length);
    }
    if (was.shuffle) await within(player.setShuffle(false));
    const first = mixed.items[0];
    await within(player.play({ uri: mixed.list.uri }, { featureIdentifier: "playlist", referrerIdentifier: "other" }, { skipTo: { uri: first.uri, uid: first.uid }, seekTo: 0 }));
    // A mixed playlist opens partway into its first song, at the point Spotify would blend in. A set starts at the top.
    if (await settle(() => state().item?.uri === first.uri)) {
      const place = () => (state().positionAsOfTimestamp ?? 0) + (state().isPaused ? 0 : Date.now() - (state().timestamp ?? Date.now()));
      for (let attempt = 0; attempt < 2; attempt += 1) {
        await nap(1400);
        if (place() > 8000) await within(player.seekTo(0));
      }
    }
    undoPlan = { done: "the DJ set stopped and your music is back where it was", run: () => goBack(was) };
  };

  // Read, check, mix and play a set file. dry only checks it and lists it.
  const loadSet = async (text, dry) => {
    const { set, problems, warnings } = checkSet(text, (uri) => {
      const facts = songFacts(uri);
      return facts?.[0] ? { bpm: facts[0] } : null;
    });
    if (!set) {
      print(`that set file can't be played. ${problems.length === 1 ? "One thing to fix" : `${problems.length} things to fix`}:`, "warn");
      for (const problem of problems.slice(0, 8)) print(`  ${problem}`, "dim");
      if (problems.length > 8) print(`  and ${problems.length - 8} more. dev/validate-set.mjs lists them all`, "dim");
      return;
    }
    const songs = set.songs.map((song, i) => ({ uri: song.uri, name: song.name, artists: song.artists ?? "", ms: (song.seconds ?? 0) * 1000, step: set.transitions?.[i] ?? null }));
    await learnSongs(songs); // Tempos and keys for songs outside the library, for the grades in the list.
    const custom = songs.filter((song) => song.step && (song.step.arm ?? "custom") === "custom").length;
    print(`${set.name}${set.dj ? `, by ${set.dj}` : ""}${set.gig ? `, for ${set.gig}` : ""}: ${songs.length} songs, ${custom} transitions of its own`);
    if (set.brief) print(set.brief, "dim");
    if (set.notes) print(set.notes, "dim");
    for (const warning of warnings.slice(0, 6)) print(warning, "dim");
    if (warnings.length > 6) print(`and ${warnings.length - 6} more warnings. dev/validate-set.mjs lists them all`, "dim");
    if (dry) {
      printSongs(songs, null);
      resultsName = set.name;
      print("this only checks the set. dj load plays it", "dim");
      return;
    }
    const was = whereItWas(); // So undo can bring the music back.
    const report = { pairs: [] };
    let mixed;
    try {
      mixed = await mixPlaylist(songs, (line) => print(line, "dim"), setWriter(songs, report));
    } catch {
      print("couldn't make the playlist for the set", "warn");
      return;
    }
    if (!mixed.items.length) {
      print("Spotify took none of the set's songs", "warn");
      return;
    }
    await checkWrites(mixed, report);
    const loadedAt = Date.now();
    for (const pair of report.pairs) addSetLog({ setId: set.setId, name: set.name, pairIndex: pair.pairIndex, arm: pair.arm, status: pair.status, source: pair.source, why: pair.why, resolved: pair.resolved, from: mixed.items[pair.row].uri, to: mixed.items[pair.row + 1].uri, list: mixed.list.uri, loadedAt });
    // A song id an agent made up still plays something. Say so when Spotify's name for a song isn't the set's.
    const plain = (name) => String(name ?? "").toLowerCase().replace(/\(.*?\)|\[.*?\]| - .*$/g, "").replace(/[^a-z0-9]+/g, "");
    const missing = songs.filter((song) => !mixed.items.some((item) => item.uri === song.uri));
    if (missing.length) print(`${missing.length} of the set's songs didn't make it into the playlist: ${missing.slice(0, 4).map((song) => song.name).join(", ")}${missing.length > 4 ? "..." : ""}`, "warn");
    const odd = mixed.items.map((item) => [item, songs.find((song) => song.uri === item.uri)]).filter(([item, song]) => song && plain(item.name) && plain(song.name) && !plain(item.name).includes(plain(song.name)) && !plain(song.name).includes(plain(item.name)));
    for (const [item, song] of odd.slice(0, 4)) print(`the set calls ${item.uri.split(":").pop()} "${song.name}", but on Spotify it's "${item.name}". The file may have the wrong id`, "warn");
    const count = (status) => report.pairs.filter((pair) => pair.status === status).length;
    const shortened = report.pairs.filter((pair) => pair.why === "shortened").length;
    print(`${count("written")} transitions written and read back, ${count("kept auto")} left to Spotify${count("failed") ? `, ${count("failed")} didn't stick` : ""}${shortened ? `. ${shortened} shortened to fit Spotify's longest blend` : ""}`, count("failed") ? "warn" : "ok");
    const reasons = new Map();
    for (const pair of report.pairs) if (pair.arm === "custom" && pair.status === "kept auto" && pair.why) reasons.set(pair.why, [...(reasons.get(pair.why) ?? []), pair.pairIndex + 1]);
    for (const [why, pairs] of reasons) print(`Spotify's own mix plays after song${pairs.length > 1 ? "s" : ""} ${pairs.join(", ")}: ${why}`, "dim");
    printSongs(mixed.items.map((item) => songs.find((song) => song.uri === item.uri) ?? { uri: item.uri, name: item.name ?? "", artists: "" }), null);
    resultsName = set.name;
    await playWorkingSet(mixed, was);
    lastSet = { set, mixed, report };
    print(`playing it now, mixed by Spotify${was.queued.length ? `. Your ${was.queued.length === 1 ? "queued song was" : `${was.queued.length} queued songs were`} set aside` : ""}. undo puts your music back. dj keep <name> keeps this set`, "ok");
  };

  // dj load <set> plays a pasted set file. dj check <set> only shows it.
  // dj audition plays only the transitions of the set loaded last: from 15 seconds before
  // each blend to 8 seconds after it, then the next. An hour's set takes about 8 minutes.
  // The file's audition list picks the pairs and their order. Nothing says which arm a pair is,
  // so a set can hold the same two songs twice, once with Spotify's own and once with its own.
  let lastSet = null;
  const audition = async () => {
    const current = lastSet;
    // Only while the set is still what's playing: after undo, or other music, there's nothing to audition.
    if (!current || state().context?.uri !== current.mixed.list.uri) {
      print("audition plays the transitions of a set you just loaded with dj load. Load one first", "dim");
      return;
    }
    const { set, mixed, report } = current;
    const player = S.Platform.PlayerAPI;
    const order = set.audition?.length ? set.audition : report.pairs.map((pair) => pair.pairIndex + 1);
    const pairs = order.map((n) => report.pairs.find((pair) => pair.pairIndex === n - 1)).filter((pair) => pair?.resolved);
    if (!pairs.length) {
      print("this set has no transitions to play", "dim");
      return;
    }
    const at = () => (state().positionAsOfTimestamp ?? 0) + (state().isPaused ? 0 : Date.now() - (state().timestamp ?? Date.now()));
    const away = () => state().context?.uri !== mixed.list.uri || lastSet !== current; // undo, or other music
    print(`playing ${pairs.length} transitions, about ${Math.max(1, Math.round(pairs.length * 0.7))} min. Note the numbers that sound wrong. undo stops it and puts your music back`, "dim");
    for (const [n, pair] of pairs.entries()) {
      const a = mixed.items[pair.row];
      const b = mixed.items[pair.row + 1];
      const from = Math.max(0, pair.resolved.startAMs - 15000);
      print(`transition ${n + 1} of ${pairs.length}`);
      await within(player.play({ uri: mixed.list.uri }, { featureIdentifier: "playlist", referrerIdentifier: "other" }, { skipTo: { uri: a.uri, uid: a.uid }, seekTo: from }));
      if (!(await settle(() => state().item?.uid === a.uid))) return print("audition stopped: Spotify didn't go to the song", "dim");
      // A mixed playlist can open at its own blend-in point, so seek until it's where it should be.
      for (let tries = 0; tries < 3 && Math.abs(at() - from) > 3000; tries += 1) {
        await within(player.seekTo(from));
        await nap(900);
      }
      const until = pair.resolved.startBMs + pair.resolved.durationMs + 8000;
      const started = Date.now();
      while (Date.now() - started < 120000) {
        await nap(500);
        if (away()) return;
        if (state().item?.uid === b.uid && at() >= until) break;
      }
    }
    if (!away()) await within(player.pause());
    print("that's all of them. undo puts your music back", "ok");
  };

  const djLoad = async (line, dry) => {
    const pasted = line.replace(/^\s*dj\s+(load|check)\s*/i, "").trim();
    if (!pasted) {
      print(`paste the set file after dj ${dry ? "check" : "load"}, all on one line. A set file is what dev/SET-FORMAT.md describes`, "dim");
      return;
    }
    await loadSet(pasted, dry);
  };

  // ---- Set files end ----


  // A command returns ASK when what followed it reads like a sentence, not
  // like its own arguments: "find me something mellow", "queue three songs
  // that mix with this". The line then goes to the model instead.
  const ASK = Symbol("ask");

  const commands = {
    help() {
      for (const [command, does] of [
        ["find deep house", "your songs by genre or mood. Mix in a tempo, key or name: find techno 130-140bpm"],
        ["find 124bpm 8A", "your songs near a tempo, in a key"],
        ["... in afroset", "end find, mix, like or set with a playlist to look only there. Also: in liked, in library"],
        ["search daft punk", "songs from all of Spotify, by title or artist"],
        ["playlists", "your playlists. playlists house lists the ones with house in the name"],
        ["genres", "the genres and moods across your songs"],
        ["find party", "occasions work too: party, workout, study, sleep, relax, dinner"],
        ["find reggae or dub", "any of several genres or moods"],
        ["find 2018", "songs you liked that year. Mix it in: find house 2018"],
        ["find 90s", "songs released in the 90s. Also find 1995-1999 and find released 2018. Mix it in: find house 90s"],
        ["top", "your most played songs this month"],
        ["shift", "change the vibe: six songs from a different genre in your library, queued to play next"],
        ["log", "the last songs played, finished or skipped and where. log skips shows only the skips"],
        ["mix", "your songs that mix cleanly with this one. Also: mix techno"],
        ["mix slower", "the same keys, a step down in tempo. Also: mix faster"],
        ["like", "your songs that sound like this one, by genre and mood. like mix also matches key and tempo. Or name any song: like mi combi"],
        ["radio", "new songs like this one from all of Spotify, that you don't have. Also: radio mix"],
        ["add 1 3 5", "queue songs from the last list. Also: add 2-6, add all"],
        ["play 2", "play one from the last list now"],
        ["play all", "play the whole list now, in place of what you had queued"],
        ["undo", "take back the last play, add or smooth"],
        ["smooth", "reorder the next 30 songs so they run into each other"],
        ["set 60m peak", "build a set: flat, up, down or peak. Add a genre: set 60m peak house"],
        ["dj <brief>", "plan, mix and play a DJ set with real transitions: dj 90 minutes, deep house building to techno. dj plan <brief> only shows it. dj keep <name> keeps it"],
        ["dj load <set>", "play a set file another app or AI wrote: paste it after dj load. dj check <set> only shows it"],
        ["dj audition", "play only the transitions of the set loaded last, about 40 seconds each"],
        ["export", "save your songs with their tempo, key, tags and release year as a file, to plan sets elsewhere"],
        ["save my list", "save the last list as a playlist"],
        ["now", "this song's tempo, key and shape: intro, outro and energy"],
        ["clear", "empty this window. Esc closes it"],
        ["bar", "a small window that stays on top, to drag to an edge of the screen. bar long or bar tall picks a shape. bar close closes it"],
        ["plain words", "anything else goes to a model on this computer. It picks the commands and remembers the conversation. Try: play something like this but slower"],
        ["model", "which model answers plain words"],
        ["key", "connect a free hosted model with an API key. key remove disconnects it"],
      ]) {
        const row = print("", "help");
        row.append(el("span", "tty-console-command", command), el("span", "", does));
      }
    },

    now() {
      const item = state().item;
      const facts = songFacts(item?.uri);
      if (!item) {
        print("nothing is playing", "dim");
        return;
      }
      print(facts ? `${item.name}: ${Math.round(facts[0])} BPM, key ${facts[1]}` : `${item.name}: Spotify has no tempo or key for this one`);
      const tags = tagsOf(item.uri).slice(0, 8);
      if (tags.length) print(`tagged ${tags.map((tag) => tag.name).join(", ")}`, "dim");
      const shape = songShape(item.uri);
      const clock = (seconds) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
      const count = (bars) => `${bars} ${bars === 1 ? "bar" : "bars"}`;
      if (shape) print(`intro ${shape.intro} s (${count(shape.introBars)}), outro ${shape.outro} s (${count(shape.outroBars)}), ${shape.lift ? `biggest lift at ${clock(shape.lift)}` : "no clear lift"}, energy ${shape.energy}, ${shape.loudness} dB`, "dim");
      print(`shape known for ${songShapes.size} songs${shapeNow.size + shapeLater.size ? `, ${shapeNow.size + shapeLater.size} waiting` : ""}`, "dim");
    },

    // Your most played songs this month, from the theme's own count (it only keeps the current month).
    async shift() {
      const picked = await shift();
      if (picked?.undone) print("took the shifted songs back out of the queue", "ok");
      else if (picked?.busy) print("still shifting, one moment", "dim");
      else if (picked?.songs) {
        print(`shifting to ${picked.name}: ${picked.songs.length} songs queued to play next. Run shift again, or click undo on up next, to take them out`, "ok");
        printSongs(picked.songs);
      } else print("couldn't find another vibe in your songs to shift to", "dim");
    },

    async log(args) {
      const skipsOnly = /^skip/i.test(args[0] ?? "");
      const rows = (await readLog(400)).filter((row) => !skipsOnly || row.end === "skipped").slice(0, 20);
      if (!rows.length) {
        print(skipsOnly ? "no skips logged yet" : "nothing logged yet. Every song that plays from now on is noted when it ends", "dim");
        return;
      }
      const recent = await readLog(100);
      const skipped = recent.filter((row) => row.end === "skipped").length;
      const clock = (ms) => `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, "0")}`;
      print(`${skipsOnly ? "your last skips" : "the last songs played"}. Of the last ${recent.length}, ${skipped} were skipped:`);
      printSongs(rows.map((row) => ({ uri: row.uri, name: `${row.name} (${row.end === "skipped" ? `skipped at ${clock(row.at)} of ${clock(row.duration)}` : "finished"}${row.seeks ? `, ${row.seeks} seek${row.seeks > 1 ? "s" : ""}` : ""})`, artists: row.artists, ms: row.duration })));
      resultsName = skipsOnly ? "Skipped" : "Recently played";
    },

    top() {
      const tracks = Object.entries(stats.months[monthKey()]?.tracks ?? {})
        .filter(([uri, track]) => trackId(uri) && track.plays > 0)
        .sort((a, b) => b[1].plays - a[1].plays || b[1].ms - a[1].ms)
        .slice(0, 20);
      if (!tracks.length) {
        print("no plays counted yet this month", "dim");
        return;
      }
      print(`your ${tracks.length} most played songs this month, counted by this theme since ${stats.since ?? "it was installed"}:`);
      printSongs(tracks.map(([uri, track]) => ({ uri, name: `${track.name} (${track.plays}x)`, artists: track.artist, ms: 0 })));
      resultsName = "Most played this month";
    },

    async genres(args) {
      const { scope } = await readScope(["genres", ...args]);
      const { songs: pool, noun } = await songsFor(scope);
      const common = commonTags(pool);
      const row = (kind, limit) => common.filter((tag) => tag[1] === kind).slice(0, limit).map((tag) => `${tag[0]} ${tag[2]}`).join(", ");
      if (!common.length) {
        print("no tags yet. They arrive in the first minute after Spotify opens", "dim");
        return;
      }
      print(`genres across ${noun.replace(/^of /, "")}: ${row("g", 40)}`);
      print(`moods: ${row("m", 20)}`);
      print("Use any of them in find, mix and set: find deep house, mix techno, set 60m peak house", "dim");
    },

    async find(args) {
      const scoped = await readScope(args);
      args = scoped.args;
      let low = 0;
      let high = 0;
      let near = 0;
      let key = "";
      let year = 0;
      let era = null; // [from, to] release years
      const words = [];
      for (let i = 0; i < args.length; i += 1) {
        const arg = args[i];
        const decade = /^(19|20)?(\d)0'?s$/i.exec(arg);
        const years = /^((?:19|20)\d\d)-((?:19|20)\d\d)$/.exec(arg);
        if (decade) {
          const start = Number(decade[1] ? `${decade[1]}${decade[2]}0` : `${Number(decade[2]) >= 3 ? 19 : 20}${decade[2]}0`);
          era = [start, start + 9];
          continue;
        }
        if (years) {
          era = [Number(years[1]), Number(years[2])].sort((a, b) => a - b);
          continue;
        }
        if (/^released$/i.test(arg) && /^(19|20)\d\d$/.test(args[i + 1] ?? "")) {
          era = [Number(args[i + 1]), Number(args[i + 1])];
          i += 1;
          continue;
        }
        const range = /^(\d{2,3})-(\d{2,3})(?:bpm)?$/i.exec(arg);
        const tempo = /^(\d{2,3})bpm$/i.exec(arg);
        const wheel = /^(1[0-2]|[1-9])([ab])$/i.exec(arg);
        if (range) [low, high] = [Number(range[1]), Number(range[2])];
        else if (tempo) near = Number(tempo[1]);
        else if (wheel) key = `${wheel[1]}${wheel[2].toUpperCase()}`;
        else if (/^(19|20)\d\d$/.test(arg)) year = Number(arg); // A plain year is the year you liked the song. find 90s, 1995-1999 or released 2018 is when it came out.
        else words.push(arg.toLowerCase());
      }
      if (!args.length) {
        print("find what? Try: find deep house, find 124bpm 8A, find techno 130-140bpm, find house 90s, find 2018, or find a name", "dim");
        return;
      }
      // "find me some sad indie" is a sentence, not a search for the words "me" and "some".
      if (words.some((word) => ["me", "some", "any", "songs", "tracks", "music", "something", "stuff", "please", "around"].includes(word))) return ASK;
      const { songs: liked, noun } = await songsFor(scoped.scope);
      let { tags, rest } = readTags(words, liked);
      // A lone word can be a genre or part of a name, so it matches either. Tagged songs come first.
      const loose = tags.length === 1 && !rest.length && !near && !high && !key;
      const search = (extra) => liked
        .map((song) => ({ song, year: song.year, facts: songFacts(song.uri), text: `${song.name} ${song.artists}`.toLowerCase(), weights: tags.map((tag) => tagWeight(song.uri, tag)) }))
        .filter(({ song, facts, text, weights }) => {
          if ((near || high || key) && !facts) return false;
          if (near && tempoApart(near, facts[0]) > 0.03) return false;
          if (high && (facts[0] < low || facts[0] > high)) return false;
          if (key && facts[1] !== key) return false;
          if (year && song.year !== year) return false;
          if (era && !(releasedIn(song.uri) >= era[0] && releasedIn(song.uri) <= era[1])) return false;
          if (!weights.every((weight, i) => weight > 0 || (loose && text.includes(tags[i].word)))) return false;
          return extra.every((word) => text.includes(word));
        })
        .map((entry) => ({ ...entry, strength: entry.weights.reduce((sum, weight) => sum + weight, 0) }));
      let songs = search(rest);
      // "skater punk": punk is a genre here and skater matches nothing. Keep the genre, drop the word, and say so.
      if (!songs.length && tags.length && rest.length) {
        songs = search([]);
        if (songs.length) print(`nothing matches "${rest.join(" ")}", so this is ${tags.map((tag) => tag.name).join(" and ")} alone`, "dim");
      }
      if (!songs.length && rest.length > 1) return ASK;
      // One word that is no name and no tag: "bluegrass", "beach". Ask which tags are nearest.
      if (!songs.length && rest.length === 1) {
        const vibe = await vibeTags(rest[0], liked);
        if (vibe) {
          print(`"${rest[0]}" is not a name or a tag here. The nearest tags, picked by the model, are ${vibe.name.replace(/^.*\((.*)\)$/, "$1")}`, "dim");
          tags = [vibe];
          rest = [];
          songs = search([]);
        }
      }
      // Order: nearest the tempo, or up a tempo range, or by how strongly the tags fit.
      // A genre with many matches is shuffled a little, so it isn't the same 20 every time.
      if (near) songs.sort((a, b) => tempoApart(near, a.facts[0]) - tempoApart(near, b.facts[0]));
      else if (high) songs.sort((a, b) => a.facts[0] - b.facts[0]);
      else if (tags.length || year || era) for (const entry of songs) entry.strength += songs.length > 20 ? Math.random() * (tags.length ? 0.3 : 1) : 0;
      if ((tags.length || year || era) && !near && !high) songs.sort((a, b) => b.strength - a.strength);
      const spread = high && songs.length > 20;
      const shown = (spread ? Array.from({ length: 20 }, (_, i) => songs[Math.floor((i * songs.length) / 20)]) : songs.slice(0, 20)).map((entry) => entry.song);
      const eraName = era ? (era[0] === era[1] ? `released in ${era[0]}` : era[1] - era[0] === 9 && era[0] % 10 === 0 ? `released in the ${era[0]}s` : `released ${era[0]} to ${era[1]}`) : "";
      const tagged = `${tags.length ? ` tagged ${tags.map((tag) => tag.name).join(" and ")}` : ""}${year ? ` added in ${year}` : ""}${era ? ` ${eraName}` : ""}`;
      const which = spread ? ", 20 spread across the range:" : songs.length > 20 ? (tags.length && !near ? ", 20 of the strongest:" : (year || era) && !tags.length && !near ? ", 20 at random:" : ", first 20:") : ":";
      if (era && !songs.length && !releaseYears.size) print("release years are still loading. Try again in a few seconds", "dim");
      print(songs.length ? `${songs.length} ${noun}${tagged}${which}` : `nothing among ${noun.replace(/^of /, "")} matches. genres lists the genres and moods you can search, and search looks through all of Spotify`, songs.length ? "" : "dim");
      printSongs(shown);
      resultsName = `Find: ${args.join(" ")}`;
    },

    async mix(args) {
      const item = state().item;
      const from = songFacts(item?.uri);
      if (!from) {
        print(item ? "Spotify has no tempo or key for the playing song" : "nothing is playing", "dim");
        return;
      }
      // "slower" and "faster": keys that fit, 4% to 15% down or up in tempo.
      const scoped = await readScope(args);
      args = scoped.args;
      const step = { slower: -1, faster: 1 }[args[0]?.toLowerCase()] ?? 0;
      const { songs: liked, noun } = await songsFor(scoped.scope);
      // Anything after that must name genres or moods: mix techno, mix slower chill.
      const { tags, rest } = readTags(args.slice(step ? 1 : 0).map((arg) => arg.toLowerCase()), liked);
      if (rest.length) {
        const vibe = await vibeTags(rest.join(" "), liked);
        if (!vibe) return ASK;
        tags.push(vibe);
      }
      const shift = (facts) => {
        const octaves = Math.log2(facts[0] / from[0]);
        return 2 ** (octaves - Math.round(octaves)) - 1;
      };
      const queued = new Set(upcoming().map((next) => next.uri));
      const songs = liked
        .filter((song) => song.uri !== item.uri && !queued.has(song.uri) && songFacts(song.uri)?.[0] && tags.every((tag) => tagWeight(song.uri, tag) > 0))
        .map((song) => ({ song, fit: transition(from, songFacts(song.uri)), shift: shift(songFacts(song.uri)) }))
        .filter((entry) => (step ? entry.fit.keyFits && entry.shift * step >= 0.04 && entry.shift * step <= 0.15 : entry.fit.grade === "clean"))
        .sort((a, b) => (step ? Math.abs(a.shift) - Math.abs(b.shift) : a.fit.cost - b.fit.cost))
        .map((entry) => entry.song);
      const tagged = tags.length ? `tagged ${tags.map((tag) => tag.name).join(" and ")} ` : "";
      const what = `${tagged}${step ? `fit ${item.name}'s key, a step ${args[0].toLowerCase()}` : `mix cleanly with ${item.name}`}`;
      print(songs.length ? `${songs.length} ${noun} ${what} (${Math.round(from[0])} ${from[1]})${songs.length > 20 ? ", closest 20:" : ":"}` : `none ${noun} ${what}`.replace("none songs", "no songs").replace("none liked", "no liked"), songs.length ? "" : "dim");
      printSongs(songs.slice(0, 20));
      resultsName = `${step ? `A step ${args[0].toLowerCase()} than` : "Mixes with"} ${item.name}`;
    },

    // like: Liked Songs that sound like a song, by the genres and moods they share.
    // "mix" alone only matches key and tempo, which pairs a latin house track
    // with an indie one. like mix asks for both.
    async like(args) {
      const scoped = await readScope(args);
      const words = scoped.args.map((arg) => arg.toLowerCase());
      const mixToo = words.includes("mix");
      const { songs: liked, noun } = await songsFor(scoped.scope);
      const from = await songNamed(words.filter((word, i) => word !== "mix" && !(i === 0 && /^(like|for|to)$/.test(word))), liked);
      if (!from) {
        print(words.length > (mixToo ? 1 : 0) ? "no song by that name among yours or on Spotify. Try the title alone" : "nothing is playing", "dim");
        return;
      }
      const mine = tagsOf(from.uri);
      if (!mine.some((tag) => tag.kind === "g")) {
        print(`Spotify has no genre tags for ${from.name}`, "dim");
        return;
      }
      // Shared tags count by the weaker of the two weights. Genres count double moods.
      const worth = (tag) => (tag.kind === "g" ? 1 : 0.5);
      const most = mine.reduce((sum, tag) => sum + tag.weight * worth(tag), 0);
      const facts = songFacts(from.uri);
      const seen = new Set([`${from.name}|${from.artists}`.toLowerCase()]);
      const songs = liked
        .filter((song) => song.uri !== from.uri && (!mixToo || transition(facts, songFacts(song.uri)).grade === "clean"))
        .map((song) => {
          const theirs = new Map(tagsOf(song.uri).map((tag) => [tag.name, tag.weight]));
          const shared = mine.filter((tag) => theirs.has(tag.name));
          return { song, genres: shared.filter((tag) => tag.kind === "g").length, score: shared.reduce((sum, tag) => sum + Math.min(tag.weight, theirs.get(tag.name)) * worth(tag), 0) / most };
        })
        .filter((entry) => entry.genres > 0 && entry.score >= 0.35)
        .sort((a, b) => b.score - a.score)
        .map((entry) => entry.song)
        .filter((song) => {
          const name = `${song.name}|${song.artists}`.toLowerCase();
          return !seen.has(name) && seen.add(name);
        });
      const sound = mine.filter((tag) => tag.kind === "g").slice(0, 4).map((tag) => tag.name).join(", ");
      print(songs.length ? `${songs.length} ${noun} sound like ${from.name} (${sound})${mixToo ? " and mix cleanly with it" : ""}${songs.length > 20 ? ", closest 20:" : ":"}` : `nothing among ${noun.replace(/^of /, "")} sounds like ${from.name} (${sound})${mixToo ? " and also mixes cleanly with it. Try like without mix" : ""}`, songs.length ? "" : "dim");
      printSongs(songs.slice(0, 20));
      resultsName = `Like ${from.name}`;
    },

    // radio: songs from Spotify's whole catalog that are like a song, leaving out
    // the ones already in Liked Songs. Spotify picks them: this is its own song radio.
    async radio(args) {
      const words = args.map((arg) => arg.toLowerCase());
      const mixToo = words.includes("mix");
      const { songs: liked } = await songsFor(null);
      const from = await songNamed(words.filter((word, i) => word !== "mix" && !(i === 0 && /^(like|for|to)$/.test(word))), liked);
      if (!from) {
        print(words.length > (mixToo ? 1 : 0) ? "no song by that name among yours or on Spotify. Try the title alone" : "nothing is playing", "dim");
        return;
      }
      const res = await fetch(`https://spclient.wg.spotify.com/inspiredby-mix/v2/seed_to_playlist/${from.uri}?response-format=json`, {
        headers: { Authorization: `Bearer ${S.Platform.AuthorizationAPI?.getState?.()?.token?.accessToken}` },
      });
      const station = res.ok ? (await res.json()).mediaItems?.[0]?.uri : null;
      const found = station ? ((await S.Platform.PlaylistAPI.getContents(station, { limit: 100, offset: 0 })).items ?? []) : [];
      const mine = new Set(liked.map((song) => song.uri));
      let songs = found
        .filter((item) => trackId(item.uri) && item.uri !== from.uri && !mine.has(item.uri))
        .map((item) => ({ uri: item.uri, name: item.name ?? "", artists: (item.artists ?? []).map((artist) => artist.name).join(", "), ms: item.duration?.milliseconds ?? 0 }));
      if (!songs.length) {
        print(found.length ? `Spotify's radio for ${from.name} is all songs you already have` : `Spotify has no radio for ${from.name}`, "dim");
        return;
      }
      // Their tempos and keys arrive in a moment. Wait briefly so the list can show them.
      wantSongs(songs.map((song) => song.uri), true);
      for (let tries = 0; tries < 25 && songs.some((song) => !songFacts(song.uri) && !indexMisses.has(trackId(song.uri))); tries += 1) await nap(100);
      const all = songs.length;
      if (mixToo) songs = songs.filter((song) => transition(songFacts(from.uri), songFacts(song.uri)).grade === "clean");
      print(songs.length ? `${all} new songs from Spotify's radio for ${from.name}${mixToo ? `. ${songs.length} mix cleanly with it` : ""}${songs.length > 20 ? ", first 20:" : ":"}` : `${all} new songs on Spotify's radio for ${from.name}, but none mix cleanly with it. Try radio without mix`, songs.length ? "" : "dim");
      printSongs(songs.slice(0, 20));
      resultsName = `Radio: ${from.name}`;
    },

    async add(args) {
      if (args.some((arg) => !/^(\d+(-\d+)?|all)$/i.test(arg))) return ASK;
      const songs = pick(args);
      if (!songs.length) {
        print(results.length ? "add which? Try: add 1 3, add 2-6 or add all" : "nothing to add yet. Run find, mix or set first", "dim");
        return;
      }
      await queueSongs(songs);
      const added = songs.map((song) => song.uri);
      undoPlan = {
        done: `took ${added.length === 1 ? "that song" : `those ${added.length} songs`} back out of the queue`,
        run: async () => {
          // The newest queued copy of each added song.
          const queue = queuedNow().reverse();
          const gone = added.map((uri) => queue.find((next) => next.uri === uri && !next.taken && (next.taken = true))).filter(Boolean);
          if (gone.length) await S.Platform.PlayerAPI.removeFromQueue(gone.map((next) => ({ uid: next.uid, uri: next.uri })));
        },
      };
    },

    async play(args) {
      if (args.some((arg) => !/^(\d+(-\d+)?|all)$/i.test(arg))) return ASK;
      const songs = pick(args);
      if (!songs.length) {
        print(results.length ? "play which? Try: play 1, or play all" : "nothing to play yet. Run find, mix or set first", "dim");
        return;
      }
      const player = S.Platform.PlayerAPI;
      // Remember what was on, so undo can put it back: the song, the place in it, and the queue.
      const now = state();
      const was = { uri: now.item?.uri, at: (now.positionAsOfTimestamp ?? 0) + (now.isPaused ? 0 : Date.now() - (now.timestamp ?? Date.now())), paused: now.isPaused !== false, queued: queuedNow().map((next) => next.uri) };
      // Several songs take over from what you had queued. One song plays next and leaves the rest alone.
      const replaced = songs.length > 1 ? queuedNow().length : 0;
      if (replaced) {
        await player.clearQueue();
        await settle(() => !queuedNow().length);
      }
      await player.addToQueue(songs.map((song) => ({ uri: song.uri })));
      const first = await settle(() => queuedNow().find((next) => next.uri === songs[0].uri));
      if (!first) {
        print(`queued ${songs.length === 1 ? songs[0].name : `${songs.length} songs`}, but couldn't jump to ${songs.length === 1 ? "it" : "the first"}`, "warn");
        return;
      }
      await player.skipTo({ uid: first.uid, uri: first.uri });
      const played = songs.map((song) => song.uri);
      undoPlan = {
        done: "your music is back where it was",
        run: async () => {
          // Clear what play queued, go back to the old song at the old place, then restore the old queue.
          const mine = queuedNow().filter((next) => played.includes(next.uri));
          if (mine.length) await player.removeFromQueue(mine.map((next) => ({ uid: next.uid, uri: next.uri })));
          if (trackId(was.uri)) {
            await player.addToQueue([{ uri: was.uri }]);
            const back = await settle(() => queuedNow().find((next) => next.uri === was.uri));
            if (back) {
              await player.skipTo({ uid: back.uid, uri: back.uri });
              await settle(() => state().item?.uri === was.uri);
              await player.seekTo(Math.max(0, Math.floor(was.at)));
              if (was.paused) await player.pause();
            }
          }
          // The old queue goes back last. Spotify drops a queue change sent while it is
          // still settling from the jump, so wait, then check it took, and send it once more if not.
          const missing = () => was.queued.filter((uri) => !queuedNow().some((next) => next.uri === uri));
          for (let attempt = 0; replaced && attempt < 3 && missing().length; attempt += 1) {
            await nap(700);
            await player.addToQueue(missing().map((uri) => ({ uri })));
            await settle(() => !missing().length);
          }
        },
      };
      if (songs.length === 1) print(`playing ${songs[0].name}. undo goes back`, "ok");
      else print(`playing ${songs.length} songs, starting with ${songs[0].name}${replaced ? `. They replaced the ${replaced} you had queued` : ""}. undo puts your music back`, "ok");
    },

    // search: Spotify's whole catalog by title or artist, for songs that aren't yours yet.
    async search(args) {
      if (!args.length) {
        print("search for what? Try: search around the world daft punk", "dim");
        return;
      }
      if (/^(for|up)$/i.test(args[0]) && args.length > 1) args = args.slice(1); // "search for fred again"
      let songs;
      try {
        songs = await catalogSearch(args.join(" "), 20);
      } catch {
        print("couldn't reach Spotify's search", "warn");
        return;
      }
      if (songs.length) await learnSongs(songs);
      print(songs.length ? `Spotify's top ${songs.length} for "${args.join(" ")}":` : `Spotify found nothing for "${args.join(" ")}"`, songs.length ? "" : "dim");
      printSongs(songs);
      resultsName = `Search: ${args.join(" ")}`;
    },

    // playlists: the playlists in your library, biggest first, or the ones matching some words.
    async playlists(args) {
      const words = args.map((arg) => arg.toLowerCase());
      const lists = (await loadPlaylists()).filter((list) => words.every((word) => list.name.toLowerCase().includes(word)));
      const shown = [...lists].sort((a, b) => Number(b.own) - Number(a.own) || b.total - a.total).slice(0, 30);
      print(lists.length ? `${lists.length} playlists${words.length ? ` matching "${words.join(" ")}"` : `, ${lists.filter((list) => list.own).length} of them yours`}${lists.length > 30 ? ". The 30 biggest:" : ":"}` : "no playlist by that name", lists.length ? "" : "dim");
      if (shown.length) print(shown.map((list) => `${list.name} (${list.total})`).join("  ·  "));
      if (shown.length) print("End a command with in <playlist> to look inside one: find house in my track ids, set 60m peak in afroset", "dim");
    },

    async smooth() {
      smoothUndo = null; // Smooth again from wherever the queue is now.
      smoothNote = null;
      await smooth();
      const result = smoothNote?.text ?? "";
      if (result === "already smooth") print("the next 30 songs are already as smooth as they get", "ok");
      else if (smoothUndo) {
        undoPlan = null; // The newest thing to undo is now this reorder.
        print(`next 30 songs reordered: ${result}. undo puts them back`, "ok");
      }
      else print("couldn't reorder the queue", "warn");
    },

    async undo() {
      if (undoPlan) {
        const plan = undoPlan;
        undoPlan = null;
        await plan.run();
        print(plan.done, "ok");
        return;
      }
      if (!smoothUndo) {
        print("nothing to undo", "dim");
        return;
      }
      smoothNote = null;
      await smooth();
      print("queue put back", "ok");
    },

    async set(args) {
      const scoped = await readScope(args);
      args = scoped.args;
      const { songs: liked, noun } = await songsFor(scoped.scope);
      // Words that aren't the length or the shape must name genres or moods: set 60m peak house.
      const { tags, rest } = readTags(args.filter((arg) => !/^\d{1,3}m?$/i.test(arg) && !SHAPES[arg.toLowerCase()]).map((arg) => arg.toLowerCase()), liked);
      if (rest.length) {
        const vibe = await vibeTags(rest.join(" "), liked);
        if (!vibe) return ASK;
        tags.push(vibe);
      }
      const minutes = Math.min(240, Math.max(10, Number((/^(\d{1,3})m?$/i.exec(args.find((arg) => /^\d/.test(arg)) ?? "") ?? [])[1] ?? 60)));
      const shape = args.map((arg) => arg.toLowerCase()).find((arg) => SHAPES[arg]) ?? "peak";
      const item = state().item;
      const start = songFacts(item?.uri) ? { uri: item.uri, facts: songFacts(item.uri) } : null;
      const tagged = tags.length ? ` of ${tags.map((tag) => tag.name).join(" and ")}` : "";
      const set = buildSet(liked.filter((song) => tags.every((tag) => tagWeight(song.uri, tag) > 0)), minutes, shape, start);
      if (!set) {
        print(`not enough ${noun.replace(/^of /, "")}${tagged ? ` tagged ${tags.map((tag) => tag.name).join(" and ")}` : " with a tempo and key"} to build a set from`.replace("not enough your songs", "not enough of your songs"), "dim");
        return;
      }
      const clean = set.songs.reduce((count, song, i) => count + (transition(i ? songFacts(set.songs[i - 1].uri) : start?.facts, songFacts(song.uri)).grade === "clean" ? 1 : 0), 0);
      // Tempos for the summary, with half and double time folded onto the set's middle tempo.
      const raw = set.songs.map((song) => songFacts(song.uri)[0]);
      const middle = [...raw].sort((a, b) => a - b)[Math.floor(raw.length / 2)];
      const tempos = raw.map((bpm) => Math.round(bpm / 2 ** Math.round(Math.log2(bpm / middle))));
      print(`${set.songs.length} songs${tagged}${scoped.scope?.list ? ` from ${scoped.scope.list.name}` : ""}, ${Math.round(set.ms / 60000)} min, ${shape}${start ? `, following ${item.name}` : ""}. ${clean} of ${set.songs.length} transitions clean`);
      print(`tempo ${tempoChart(set)}  ${tempos[0]} to ${tempos.at(-1)} BPM, top ${Math.max(...tempos)}`, "chart");
      printSongs(set.songs, start?.facts);
      resultsName = `Set: ${minutes} min ${shape}${tagged}, ${new Date().toLocaleDateString(undefined, { month: "short", day: "numeric" })}`;
      print("play all starts it. save keeps it as a playlist. Run set again for a different one", "dim");
    },

    // dj <brief>: plan a set, pick it, write its transitions and play it. dj keep <name> keeps the playlist.
    async dj(args, line) {
      // dj load and dj check play or show a set file written somewhere else.
      if (/^(load|check)$/i.test(args[0] ?? "")) return djLoad(line, args[0].toLowerCase() === "check");
      if (/^audition$/i.test(args[0] ?? "")) return audition();
      const lists = await loadPlaylists();
      if (args[0]?.toLowerCase() === "keep") {
        const list = lists.find((entry) => entry.own && entry.name === DJ_LIST);
        const name = args.slice(1).join(" ").trim();
        if (!list || !name) {
          print(list ? "keep it as what? Try: dj keep friday warm up" : "no DJ set to keep yet", "dim");
          return;
        }
        await S.Platform.PlaylistAPI.updateDetails(list.uri, { name });
        list.name = name;
        print(`kept as "${name}", with its transitions. The next dj starts a fresh set`, "ok");
        return;
      }
      if (!args.length) {
        print("dj what? Describe the set: dj 90 minutes, start with deep house, build to techno", "dim");
        return;
      }
      // dj plan <brief> shows the plan and the songs without playing anything.
      const dry = args[0]?.toLowerCase() === "plan" && args.length > 1;
      if (dry) args = args.slice(1);
      const scoped = await readScope(args);
      const brief = line.replace(/^\s*dj\s+(plan\s+)?/i, "").trim();
      let { songs: pool, noun } = await songsFor(scoped.scope);
      // An era in the brief (80s, 80s and 90s, 1985-1999) keeps the set to songs released then.
      const decades = [...brief.matchAll(/\b(19|20)?([0-9])0'?s\b/gi)].map((m) => Number(m[1] ? `${m[1]}${m[2]}0` : `${Number(m[2]) >= 3 ? 19 : 20}${m[2]}0`));
      const spans = [...decades.map((start) => [start, start + 9]), ...[...brief.matchAll(/\b((?:19|20)\d\d)\s*(?:-|to)\s*((?:19|20)\d\d)\b/gi)].map((m) => [Number(m[1]), Number(m[2])].sort((a, b) => a - b))];
      if (spans.length) {
        const from = Math.min(...spans.map((span) => span[0]));
        const to = Math.max(...spans.map((span) => span[1]));
        const then = pool.filter((song) => releasedIn(song.uri) >= from && releasedIn(song.uri) <= to);
        if (then.length >= 30) {
          pool = then;
          noun = `of your songs released ${from} to ${to}`;
          print(`keeping to the ${then.length} songs released ${from} to ${to}`, "dim");
        } else print(`only ${then.length} of your songs came out ${from} to ${to}, so the set isn't limited to them`, "dim");
      }
      print("planning the set...", "dim");
      const plan = await planSet(brief, pool);
      const set = pickSet(plan, pool);
      let clock = 0;
      for (const phase of plan.phases) {
        const span = phase.part * plan.minutes;
        print(`  ${String(Math.round(clock)).padStart(3)} to ${String(Math.round(clock + span)).padEnd(3)} min   ${(phase.names.join(" or ") || "anything").padEnd(30)} ${Math.round(phase.from)} to ${Math.round(phase.to)} BPM   ${phase.blend} blends${phase.pool < 8 ? `   (only ${phase.pool} songs fit)` : ""}`);
        clock += span;
      }
      if (set.songs.length < 4) {
        print(`not enough ${noun.replace(/^of /, "")} fit that plan to make a set. Try broader genres, or add: in library`, "dim");
        return;
      }
      if (dry) {
        const tempos = set.songs.map((song) => Math.round(songFacts(song.uri)[0]));
        print(`${plan.name}: ${set.songs.length} songs, ${Math.round(set.ms / 60000)} min, ${tempos[0]} to ${tempos.at(-1)} BPM, top ${Math.max(...tempos)}`);
        printSongs(set.songs, null);
        resultsName = plan.name;
        print("this is only the plan. Run it without the word plan to mix and play it", "dim");
        return;
      }
      const was = whereItWas(); // So undo can bring the music back.
      let mixed;
      try {
        mixed = await mixPlaylist(set.songs, (text) => print(text, "dim"));
      } catch {
        print("couldn't make the playlist for the set", "warn");
        return;
      }
      const clean = set.songs.reduce((count, song, i) => count + (i && transition(songFacts(set.songs[i - 1].uri), songFacts(song.uri)).grade === "clean" ? 1 : 0), 0);
      const tempos = set.songs.map((song) => songFacts(song.uri)[0]);
      const low = Math.min(...tempos);
      const high = Math.max(...tempos, low + 6);
      print(`${plan.name}: ${set.songs.length} songs, ${Math.round(set.ms / 60000)} min. ${clean} of ${set.songs.length - 1} transitions clean, ${mixed.written} blends rewritten`);
      print(`tempo ${tempos.map((bpm) => "▁▂▃▄▅▆▇█"[Math.min(7, Math.floor(((bpm - low) / (high - low)) * 8))]).join("")}  ${Math.round(tempos[0])} to ${Math.round(tempos.at(-1))} BPM, top ${Math.round(Math.max(...tempos))}`, "chart");
      printSongs(set.songs, null);
      resultsName = plan.name;
      await playWorkingSet(mixed, was);
      print(`playing it now, mixed by Spotify${was.queued.length ? `. Your ${was.queued.length === 1 ? "queued song was" : `${was.queued.length} queued songs were`} set aside` : ""}. undo puts your music back. dj keep <name> keeps this set`, "ok");
    },

    // export: your songs with their tempo, key, tags and release year, as a file to give an agent.
    async export(args) {
      const { scope } = await readScope(["export", ...args]);
      print("reading your songs and playlists...", "dim");
      const { text, counts, noun } = await libraryFile(scope);
      if (!counts.songs) {
        print("no songs to export", "dim");
        return;
      }
      const row = print(`${counts.songs} ${noun.replace(/^of (your )?/, "")}: ${counts.tempo} with a tempo and key, ${counts.tags} with tags, ${counts.released} with a release year${counts.features ? `, ${counts.features} with phrases and energy` : ""}. ${(text.length / 1e6).toFixed(1)} MB `, "ok");
      const save = el("button", "tty-console-link", "save the file");
      save.type = "button";
      save.addEventListener("click", () => saveText(text, `spotify-library-${new Date().toISOString().slice(0, 10)}.json`));
      row.append(save);
      if (counts.tempo < counts.songs * 0.95) print("some songs are still being indexed. Export again in a minute for a fuller file", "dim");
    },

    async save(args, line) {
      if (!results.length) {
        print("nothing to save yet. Run find, mix or set first", "dim");
        return;
      }
      const typed = line
        .replace(/^\s*save\s*/i, "")
        .replace(/^(?:(?:it|this|that|them|these|those|the (?:list|set|songs))\s+)?(?:(?:as|called|named)\s+)?/i, "")
        .replace(/^["'](.*)["']$/, "$1")
        .trim();
      const name = typed || resultsName || "Console list";
      const uri = await S.Platform.RootlistAPI.createPlaylist(name, { before: "start" });
      if (!uri) {
        print("couldn't create the playlist", "warn");
        return;
      }
      await S.Platform.PlaylistAPI.add(uri, results.map((song) => song.uri), { after: "end" });
      const row = print(`saved ${results.length} songs as "${name}" `, "ok");
      const open = el("button", "tty-console-link", "open");
      open.type = "button";
      open.addEventListener("click", () => {
        S.Platform.History.push(`/playlist/${uri.split(":").pop()}`);
        closeConsole();
      });
      row.append(open);
    },

    async model(args) {
      const provider = savedKey();
      let models;
      try {
        models = provider ? await listHosted(provider) : await installedModels();
      } catch {
        if (provider) print(`couldn't reach ${provider.name} with the saved key. Run key to replace it`, "warn");
        else modelHelp();
        return;
      }
      if (args[0] && !models.includes(args[0])) print(`${provider?.name ?? "Ollama"} has no model called "${args[0]}"`, "dim");
      else if (args[0]) localStorage.setItem(MODEL_KEY, args[0]);
      const current = provider ? pickHosted(provider, models) : await chosenModel();
      const where = provider ? ` at ${provider.name}` : ollama?.endsWith("11435") ? " on the console's own Ollama" : " in Ollama on this computer";
      print(models.length ? `plain words go to ${current}${where}. Others: ${models.filter((name) => name !== current).slice(0, 14).join(", ") || "none"}. Switch with: model <name>` : `${provider?.name ?? "Ollama"} has no models to use`);
    },

    // key: connect a hosted model, see what is connected, or remove it.
    async key(args) {
      if (args[0]?.toLowerCase() === "remove") {
        localStorage.removeItem(KEY_KEY);
        localStorage.removeItem(MODEL_KEY);
        hostedModels.clear();
        print("key removed. Plain words go back to Ollama on this computer, if it is running", "ok");
        return;
      }
      if (args.length) {
        await connectKey(args.join(" "));
        return;
      }
      const provider = savedKey();
      print(provider ? `connected to ${provider.name}. key remove disconnects it. Paste a new key in the box above to replace it` : "no key saved. Paste one in the box above", provider ? "ok" : "dim");
      showSetup(true);
    },

    bar(args) {
      const word = args[0]?.toLowerCase();
      if (word === "close") {
        closeBar();
        return;
      }
      openBar(["long", "tall"].includes(word) ? word : undefined).then((problem) => print(problem || "bar open. Drag it to an edge of the screen. It closes when Spotify reloads", problem ? "warn" : "ok"));
    },

    clear() {
      consoleOut.replaceChildren();
      chat.length = 0; // A clean window is a new conversation.
    },
  };

  const HISTORY_KEY = "tty-console-history";
  let history = [];
  try {
    history = JSON.parse(localStorage.getItem(HISTORY_KEY) ?? "[]");
  } catch {}
  let historyAt = -1; // -1: a new line; 0: the last command; and so on back.
  let consoleBusy = false;

  // ---- Plain words: a model on this computer turns a sentence into commands ----
  //
  // Anything that isn't a command goes to Ollama (ollama.com), a program that
  // runs language models locally. The model never touches Spotify. It reads
  // the request and the playing song, and answers with commands from the
  // list above, which then run like typed ones. It needs one setting,
  // because Ollama refuses pages it hasn't been told about: OLLAMA_ORIGINS
  // must include this page's address.
  // Ollama answers one request at a time, so if another program keeps it busy
  // the console waits in line. A second Ollama on port 11435, kept for the
  // console (ollama-console.sh), is tried first; the usual one is the fallback.
  const OLLAMA_PORTS = [11435, 11434];
  let ollama = null; // The address that answered last.
  const MODEL_KEY = "tty-console-model";
  const MODEL_GUIDE = [
    'You are the assistant inside a console in Spotify. You turn what the user says into console commands, and you may ask one short question when you need to. Answer with JSON only, in this shape: {"say": "...", "commands": ["..."]}.',
    "Commands:",
    "find <genre or mood> <words> <N>bpm <key>   list songs from the user's own songs, which are their Liked Songs and the playlists they made. All parts are optional. Genre and mood names must come from the tag list given with each request, for example: find deep house, find chill hip hop. <N>bpm is a tempo, and a range is written like 120-128bpm. <key> is a Camelot code such as 8A or 11B. Other words match song titles and artist names.",
    "find <year>   list songs the user added in that year, for example: find 2018, or find house 2018. This is the year they saved the song, not the year it came out.",
    "find <decade> or find released <year>   list songs by when they came out, for example: find 80s, find house 90s, find 1995-1999, find released 2019.",
    "search <words>   list songs from Spotify's whole catalog by title or artist. Use it when the user asks for a specific song or artist by name, since it may not be among their songs.",
    "playlists   list the user's playlists.",
    "find, mix, like and set can end with in <playlist name> to look only inside that playlist, with in liked for Liked Songs only, or with in library for every playlist they follow too. Example: find techno in house edm.",
    "top   list the user's most played songs this month. This is the only play count there is.",
    "shift   change the vibe: queue six songs from a random different genre in the user's own songs, starting with one that mixes out of the playing song. Use it when the user wants something different, a change, a switch-up or a surprise, without naming what.",
    "log   list the last songs played and whether each was finished or skipped. log skips lists only the skipped ones.",
    'A plain year in a request ("from 2019", "in 2021") means the year the user liked the songs, so use find with that year. "Released", "came out", "new in" or a decade means when songs came out: use find <decade> or find released <year>.',
    "mix <genre>   list the user's songs that mix cleanly with the playing song: a matching key and a tempo within 6%. The genre is optional. mix slower lists ones 4% to 15% slower, mix faster 4% to 15% faster. mix does not look at how songs sound.",
    "like <song>   list the user's songs that sound like a song: the same genres and moods. Without a song it uses the playing one. A song is named by its title, as in like mi combi, and can be any song on Spotify. like mix, or like <song> mix, keeps only the ones that also mix cleanly with it.",
    "radio <song>   list songs from Spotify's whole catalog that are like a song and are not among the user's songs. Without a song it uses the playing one, and a named song can be any song on Spotify. This is the only way to find new music. radio mix keeps only the ones that mix cleanly.",
    "set <minutes>m <shape> <genre>   list a set built from the user's songs that starts from the playing song. Shape is flat, up, down or peak. The genre is optional.",
    "dj <brief>   plan a DJ set from the brief, pick the songs, write beatmatched transitions between them and play it. The brief is free text: length, genres, moods, how it starts, builds and ends, and it can end with in <playlist>. Use it when the user asks you to DJ, to mix, or for a set with real transitions. Pass the user's own words as the brief.",
    "export   save the user's songs with tempo, key, tags and release year as a file, for planning sets in another app or AI.",
    "dj load   play a set file. The user pastes the file after dj load themselves; you never write one. If they ask to play a set file, tell them to paste it after dj load and give no commands.",
    "dj audition   play only the transitions of the set loaded last, from just before each blend to just after. Use it when the user wants to hear or check the transitions.",
    "play all   start playing the last list now, in place of the songs the user had queued. play <number> plays one song from it.",
    "add <numbers>   add songs from the last list to the queue without interrupting the music, for example: add 1 2 3. Or: add all.",
    "save <name>   save the last list as a playlist with that name.",
    "smooth   reorder the next 30 queued songs so they run into each other.",
    "undo   take back the last play, add or smooth, and put the music and queue back as they were.",
    "now   show the playing song's tempo, key and tags.",
    "Rules:",
    "Use only these commands, at most 4, in the order they should run. A list command (find, mix, set) must come before play, add or save, unless the user means the list already in the console.",
    'When the user asks to play, hear, put on or switch to something, finish with "play all". When they ask to queue or add, use add. When they only ask to find or see songs, just list them.',
    "For a genre or mood, use the closest names from the tag list. Use one or two tags, never more. If the user asks for a style that is not in the list, use its nearest tag and add a tempo range that fits it (hard techno: techno 140-160bpm). If nothing in the list is close, do not refuse: run find with the user's own word, which also matches titles and artists.",
    "To search several genres or moods at once, join them with or: find psychedelic rock or reggae or dub. mix and set take the same form.",
    "A vibe, scene or type of person (stoner, hippie, beach day, late night drive, heartbreak) is never a reason to refuse. You know what music fits it. Pick the two to four closest names from the tag list, join them with or, and say which you chose.",
    "Occasions work as search words too: party, workout, gym, running, hype, driving, study, focus, work, sleep, relax, dinner. Pass the occasion word itself, for example: find party.",
    'Words such as like, similar to, more of this and in this style mean like, never mix alone. Use mix alone only when the user asks purely about mixing, blending or transitions. New, discover, recommend, or something I have not heard mean radio.',
    "Never answer a question about the playing song from memory. Use now.",
    "A new request needs a new list. Use play <number> or add on the last list only when the user is plainly talking about that list (play the third one, add those).",
    "Be honest about what the console can't know: which songs are the user's favorites, what is best, or lyrics. Don't pretend. Say what you can't tell, do the nearest real thing, and say what that is.",
    '"say" is one or two short plain sentences: what you are doing, or a question. After playing or listing songs you may end with one offer, such as: Want these saved as a playlist?',
    "Nothing happens unless its command is in commands. Never say you are saving, playing or queueing without the command for it.",
    "The conversation continues across requests. If the user says yes, or gives a name, act on your last offer with its command. A playlist needs a name: if the user agreed but gave none, ask what to call it and give no commands. Once you have the name, the command is save <name>.",
    "If the request can't be done with these commands, give no commands and say so.",
    "Examples (they assume these names are in the tag list; only ever use names that are):",
    'Request: queue 3 songs that mix with this -> {"say": "Queueing three songs that mix with it.", "commands": ["mix", "add 1 2 3"]}',
    'Request: queue a few techno tracks that mix with this -> {"say": "Queueing techno that mixes with it.", "commands": ["mix techno", "add 1 2 3"]}',
    'Request: play some jazz -> {"say": "Playing jazz from your songs. Want these saved as a playlist?", "commands": ["find jazz", "play all"]}',
    'Request: play some hard techno -> {"say": "Playing your fastest techno, 140 to 160 BPM. Want these saved as a playlist?", "commands": ["find techno 140-160bpm", "play all"]}',
    'Request: play some reggae -> {"say": "Reggae is not one of your tags, so I am searching the word.", "commands": ["find reggae", "play all"]}',
    'Request: play one of my favorite songs from 2018 -> {"say": "I can\'t tell which songs are your favorites. Here are songs you added in 2018, and I am playing one.", "commands": ["find 2018", "play 1"]}',
    'Request: play the best song ever -> {"say": "I can\'t judge that. Here are your most played songs this month, and I am playing the top one.", "commands": ["top", "play 1"]}',
    'Request: queue 5 hip hop songs from 2019 -> {"say": "Queueing five hip hop songs you added in 2019.", "commands": ["find hip hop 2019", "add 1 2 3 4 5"]}',
    'Request: chill songs I liked in 2020 -> {"say": "Here are chill songs you added in 2020.", "commands": ["find chill 2020"]}',
    'Request: play some house from 2019 and save it as throwback -> {"say": "Playing house you added in 2019 and saving it as throwback.", "commands": ["find house 2019", "play all", "save throwback"]}',
    'Request: play something released in the 90s -> {"say": "Playing songs of yours from the 90s.", "commands": ["find 90s", "play all"]}',
    'Request: songs that came out in 2019 -> {"say": "Here are your songs released in 2019.", "commands": ["find released 2019"]}',
    'Request: play songs like this -> {"say": "Playing songs of yours that sound like this one.", "commands": ["like", "play all"]}',
    'Request: play songs like Mi Combi by Ollie BC that mix well with it -> {"say": "Playing songs of yours that sound like Mi Combi and mix cleanly with it.", "commands": ["like mi combi mix", "play all"]}',
    'Request: find songs like Mi Combi that mix well with it -> {"say": "Here are songs of yours that sound like Mi Combi and mix cleanly with it. Want me to play them?", "commands": ["like mi combi mix"]}',
    'Request: what mixes with this -> {"say": "Here are songs of yours in a matching key and tempo.", "commands": ["mix"]}',
    'Request: recommend me something new -> {"say": "Here are new songs like the one playing, from Spotify\'s radio. Want me to play them?", "commands": ["radio"]}',
    'Request: play me new music like this that will mix well -> {"say": "Playing new songs like this one that mix cleanly with it.", "commands": ["radio mix", "play all"]}',
    'Request: play the song that goes na na na -> {"say": "I can\'t search lyrics. Tell me the title or the artist and I will find it.", "commands": []}',
    'Request: play something upbeat but not too fast -> {"say": "Playing upbeat songs between 95 and 118 BPM.", "commands": ["find upbeat 95-118bpm", "play all"]}',
    'Request: I am hosting a dinner, put something on -> {"say": "Playing dinner music from your songs: lounge, smooth and classy.", "commands": ["find dinner", "play all"]}',
    'Request: what have I been listening to most -> {"say": "Here are your most played songs this month.", "commands": ["top"]}',
    'Request: switch it up, I\'m bored of this -> {"say": "Shifting to something different.", "commands": ["shift"]}',
    'Request: what did I just listen to -> {"say": "Here are the last songs you played.", "commands": ["log"]}',
    'Request: what songs have I been skipping -> {"say": "Here are the songs you skipped lately.", "commands": ["log skips"]}',
    'Request: what genre is this -> {"say": "Here are its tempo, key and tags.", "commands": ["now"]}',
    'Request: play some music I can party to -> {"say": "Playing party music from your songs: club, dance and pump up.", "commands": ["find party", "play all"]}',
    'Request: play some stoner music -> {"say": "Playing stoner music from your songs: psychedelic rock, reggae, dub and trip hop.", "commands": ["find psychedelic rock or reggae or dub or trip hop", "play all"]}',
    'Request: play some hippie music -> {"say": "Playing hippie music from your songs: folk rock, psychedelic rock and classic rock.", "commands": ["find folk rock or psychedelic rock or classic rock", "play all"]}',
    'Request: an hour set of stoner music that builds -> {"say": "Here is a one hour set of psychedelic rock, reggae and dub that builds. Want me to play it or save it?", "commands": ["set 60m up psychedelic rock or reggae or dub"]}',
    'Request: play some polka -> {"say": "Polka is not one of your tags, so I am searching the word.", "commands": ["find polka", "play all"]}',
    'Request: something for a rainy day -> {"say": "Playing rainy day music: melancholy, mellow and cozy.", "commands": ["find melancholy or mellow or cozy", "play all"]}',
    'Request: something chill to work to -> {"say": "Playing chill songs from your songs.", "commands": ["find chill", "play all"]}',
    'Request: play something like this but slower -> {"say": "Switching to slower songs in a matching key. Want these saved as a playlist?", "commands": ["mix slower", "play all"]}',
    'Request: yes, call it warehouse -> {"say": "Saving it as warehouse.", "commands": ["save warehouse"]}',
    'Request: sure, name it late night -> {"say": "Saving it as late night.", "commands": ["save late night"]}',
    'Request: save it as pregame -> {"say": "Saving it as pregame.", "commands": ["save pregame"]}',
    'Request: play it -> {"say": "Playing the list.", "commands": ["play all"]}',
    'Request: yes -> {"say": "What should I call the playlist?", "commands": []}',
    'Request: play Around the World by Daft Punk -> {"say": "Playing Around the World by Daft Punk.", "commands": ["search around the world daft punk", "play 1"]}',
    'Request: play some house from my track ids playlist -> {"say": "Playing house from your Track IDs playlist.", "commands": ["find house in track ids", "play all"]}',
    'Request: build an hour set from my afroset playlist -> {"say": "Here is a one hour set from Afroset. Want me to play it or save it?", "commands": ["set 60m peak in afroset"]}',
    'Request: go back to what I was listening to -> {"say": "Putting your music back.", "commands": ["undo"]}',
    'Request: put on Hey Ya -> {"say": "Playing Hey Ya.", "commands": ["search hey ya", "play 1"]}',
    'Request: queue 3 songs from my house playlist that mix with this -> {"say": "Queueing three songs from your House playlist that mix with it.", "commands": ["mix in house", "add 1 2 3"]}',
    'Request: find new music like Around the World by Daft Punk -> {"say": "Here are new songs like Around the World, from Spotify\'s radio. Want me to play them?", "commands": ["radio around the world daft punk"]}',
    'Request: put on some deftones -> {"say": "Playing Deftones from your songs.", "commands": ["find deftones", "play all"]}',
    'Request: build me an hour long house set that climbs -> {"say": "Here is a one hour house set that climbs. Want me to play it or save it?", "commands": ["set 60m up house"]}',
    'Request: DJ for me for an hour, start with deep house and end on techno -> {"say": "Planning and mixing an hour that goes from deep house to techno.", "commands": ["dj an hour, start with deep house and end on techno"]}',
    'Request: mix me a chill sunset set and play it -> {"say": "Planning and mixing a chill sunset set.", "commands": ["dj a chill sunset set"]}',
    'Request: keep that set, call it rooftop -> {"say": "Keeping the set as rooftop.", "commands": ["dj keep rooftop"]}',
    'Request: export my library so I can plan a set -> {"say": "Getting your songs ready. Click save the file when it appears.", "commands": ["export"]}',
    'Request: play the set file I made -> {"say": "Paste the set file after dj load, all on one line, and I will mix and play it.", "commands": []}',
    'Request: tidy up my queue -> {"say": "Smoothing the queue.", "commands": ["smooth"]}',
    'Request: what is the weather -> {"say": "I can only find, play, queue and save music here.", "commands": []}',
  ].join("\n");
  const MODEL_REPLY = { type: "object", properties: { say: { type: "string" }, commands: { type: "array", items: { type: "string" } } }, required: ["say", "commands"] };

  let asking = null; // The request in flight, so Ctrl+C or a minute's wait can drop it.
  const chat = []; // Earlier requests and answers, so "yes, call it friday" makes sense.
  let awaitingName = false; // The model just asked what to call a playlist. The next line is the name.
  const installedModels = async () => {
    for (const port of OLLAMA_PORTS) {
      try {
        const res = await fetch(`http://localhost:${port}/api/tags`, { signal: AbortSignal.timeout(3000) });
        if (!res.ok) continue;
        ollama = `http://localhost:${port}`;
        return ((await res.json()).models ?? []).map((model) => model.name);
      } catch {}
    }
    ollama = null;
    throw new Error("no Ollama");
  };
  const chosenModel = async () => {
    const models = await installedModels();
    const saved = localStorage.getItem(MODEL_KEY);
    return (saved && models.includes(saved) ? saved : null) ?? models.find((name) => /^qwen/i.test(name)) ?? models[0] ?? null;
  };

  // ---- A hosted model, for people without Ollama ----
  //
  // Paste an API key and plain words go to that provider instead. Several
  // have a free tier, and all of these speak the same chat format. The key
  // is kept in Spotify's own storage on this computer. With a key, each
  // request (your sentence, the playing song, your genre names and the last
  // list) is sent to the provider. Nothing else is.
  const KEY_KEY = "tty-console-key";
  const SETUP_KEY = "tty-console-setup";
  const PROVIDERS = [
    { name: "Groq", match: /^gsk_/, base: "https://api.groq.com/openai/v1", prefer: [/llama-3\.3-70b/, /llama.*70b/, /gpt-oss-120b/, /qwen/, /llama/] },
    { name: "Google Gemini", match: /^AIza/, base: "https://generativelanguage.googleapis.com/v1beta/openai", prefer: [/gemini-[\d.]+-flash$/, /gemini-[\d.]+-flash-(?!lite)/, /gemini.*flash/] },
    { name: "OpenRouter", match: /^sk-or-/, base: "https://openrouter.ai/api/v1", only: /:free$/, prefer: [/llama-3\.3-70b/, /gpt-oss/, /qwen/, /gemini/, /deepseek/, /mistral/, /llama/] },
    { name: "Cerebras", match: /^csk-/, base: "https://api.cerebras.ai/v1", prefer: [/llama-3\.3-70b/, /llama.*70b/, /gpt-oss/, /qwen/, /llama/] },
  ];
  const NOT_CHAT = /whisper|tts|embed|guard|image|audio|rerank|moderation|speech|vision-preview|live|veo|imagen/i;
  // Which provider a pasted key belongs to. "https://host/v1 key" names any other server that speaks the same format.
  const readKey = (text) => {
    const custom = /^(https?:\/\/\S+)\s+(\S+)$/.exec(text.trim());
    if (custom) return { name: new URL(custom[1]).host, base: custom[1].replace(/\/+$/, ""), key: custom[2] };
    const provider = PROVIDERS.find((known) => known.match.test(text.trim()));
    return provider ? { name: provider.name, base: provider.base, key: text.trim() } : null;
  };
  const savedKey = () => {
    try {
      return JSON.parse(localStorage.getItem(KEY_KEY) ?? "null");
    } catch {
      return null;
    }
  };
  const hostedModels = new Map(); // provider address -> its model names, for this session
  const listHosted = async (provider) => {
    if (hostedModels.has(provider.base)) return hostedModels.get(provider.base);
    const res = await fetch(`${provider.base}/models`, { headers: { Authorization: `Bearer ${provider.key}` }, signal: AbortSignal.timeout(10000) });
    if (!res.ok) throw Object.assign(new Error("models"), { status: res.status });
    const known = PROVIDERS.find((entry) => entry.base === provider.base);
    const ids = ((await res.json()).data ?? []).map((model) => String(model.id ?? "").replace(/^models\//, "")).filter((id) => id && !NOT_CHAT.test(id) && (!known?.only || known.only.test(id)));
    hostedModels.set(provider.base, ids);
    return ids;
  };
  // The saved choice, else the provider's best general model by name, newest first.
  const pickHosted = (provider, ids) => {
    const saved = localStorage.getItem(MODEL_KEY);
    if (saved && ids.includes(saved)) return saved;
    const newest = [...ids].sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
    for (const pattern of PROVIDERS.find((entry) => entry.base === provider.base)?.prefer ?? []) {
      const hit = newest.find((id) => pattern.test(id));
      if (hit) return hit;
    }
    return ids[0] ?? null;
  };

  // Who answers plain words: the hosted model if a key is saved, else Ollama. Null model means none found.
  const answerer = async () => {
    const provider = savedKey();
    if (provider) return { provider, model: pickHosted(provider, await listHosted(provider)), label: provider.name };
    return { provider: null, model: await chosenModel(), label: "Ollama" };
  };

  // One question to the model, answered as JSON in the given shape.
  const think = async (who, messages, shape, signal) => {
    if (!who.provider) {
      const body = { model: who.model, stream: false, think: false, format: shape, options: { temperature: 0, num_ctx: 8192, num_predict: 700 }, messages };
      let res = await fetch(`${ollama}/api/chat`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal });
      if (!res.ok) {
        delete body.think; // Models that don't reason step by step reject the switch.
        res = await fetch(`${ollama}/api/chat`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal });
      }
      return JSON.parse((await res.json()).message.content);
    }
    const body = { model: who.model, messages, temperature: 0, max_tokens: 500, response_format: { type: "json_object" } };
    const post = () => fetch(`${who.provider.base}/chat/completions`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${who.provider.key}` }, body: JSON.stringify(body), signal });
    let res = await post();
    if (res.status === 400) {
      delete body.response_format; // Not every model takes the JSON switch. The instructions ask for JSON anyway.
      res = await post();
    }
    if (!res.ok) throw Object.assign(new Error("hosted"), { status: res.status });
    const text = (await res.json()).choices?.[0]?.message?.content ?? "";
    return JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
  };

  const modelHelp = () => {
    print("That isn't a command, and no model is connected to answer plain words. Two ways to connect one:", "dim");
    print("  key      paste a free API key (Groq, Gemini, OpenRouter or Cerebras). Nothing to install", "dim");
    print("  Ollama   run a model on this computer: ollama.com, then see the README", "dim");
    print("help lists the commands that work without either.", "dim");
  };

  const ask = async (line) => {
    let who;
    try {
      who = await answerer();
    } catch (error) {
      if (savedKey()) print(error.status === 401 || error.status === 403 ? `${savedKey().name} rejected the saved key. Run key to replace it` : `couldn't reach ${savedKey().name}. Check the connection and try again`, "warn");
      else modelHelp();
      return;
    }
    if (!who.model) {
      print(who.provider ? `${who.provider.name} lists no model this key can use` : "Ollama is running but has no models. Run: ollama pull qwen3:8b", "dim");
      return;
    }
    const model = who.model;
    const item = state().item;
    const facts = songFacts(item?.uri);
    const playing = item ? `${item.name} by ${(item.artists ?? []).map((artist) => artist.name).join(", ")}${facts ? `, ${Math.round(facts[0])} BPM, key ${facts[1]}` : ""}` : "nothing";
    const waiting = print(`asking ${model}... (Ctrl+C stops)`, "dim");
    let reply = null;
    let failure = 0;
    asking = new AbortController();
    const signal = asking.signal;
    nap(60000).then(() => asking?.signal === signal && asking.abort("slow")); // Only if this same request is still waiting.
    try {
      // The genres and moods this library actually has, so the model picks real names.
      const known = commonTags(await loadLibrary().catch(() => [])).filter((tag) => tag[1] !== "o").slice(0, 160).map((tag) => tag[0]).join(", ");
      const list = results.length ? `${results.length} songs (${resultsName}): ${results.slice(0, 6).map((song, i) => `${i + 1}. ${song.name} by ${song.artists}`).join("; ")}${results.length > 6 ? "; ..." : ""}` : "empty";
      const messages = [{ role: "system", content: MODEL_GUIDE }, ...chat.slice(-8), { role: "user", content: `Tag list: ${known || "none yet"}.\nPlaying now: ${playing}.\nLast list in the console: ${list}.\nRequest: ${line}` }];
      reply = await think(who, messages, MODEL_REPLY, signal);
      // Small models sometimes announce an action and forget its command. Ask once more.
      const claimed = /\b(sav|play|queu|add|switch|smooth)(ed|ing)\b/i.test(reply.say ?? "");
      const gaveUp = /can't find|cannot find|not (one of|in) your tags|another genre/i.test(reply.say ?? "");
      if (!(reply.commands ?? []).length && (claimed || gaveUp)) {
        const nudge = claimed
          ? "You gave no commands, so nothing happened. Answer again with the commands for what you just said."
          : "Don't stop there. If the request is a vibe or a scene, pick the two to four names from the tag list that fit it, join them with or in a find command, and say which you chose. If it is one specific genre the list doesn't have, run find with the user's own word.";
        messages.push({ role: "assistant", content: JSON.stringify(reply) }, { role: "user", content: nudge });
        reply = await think(who, messages, MODEL_REPLY, signal).catch(() => reply);
      }
    } catch (error) {
      failure = error?.status ?? 0;
    }
    asking = null;
    waiting.remove();
    if (!reply) {
      if (signal.reason === "stop") print("^C", "dim");
      else if (signal.reason === "slow") print(`${model} took over a minute, so the request was dropped. ${who.provider ? "" : "Another program may be keeping Ollama busy. "}Commands still work (help)`, "warn");
      else if (failure === 401 || failure === 403) print(`${who.label} rejected the key. Run key to replace it`, "warn");
      else if (failure === 429) print(`${who.label}'s free limit is used up for now. Try again in a minute, or use a command (help)`, "warn");
      else print(`${model} didn't give a usable answer. Try again, or use a command (help)`, "warn");
      return;
    }
    let lines = (Array.isArray(reply.commands) ? reply.commands : []).filter((command) => typeof command === "string" && command.trim()).slice(0, 4);
    // Asked to find or show, not to play: a small model often plays anyway. Don't let it.
    if (/^(find|show|list|search|look up|what|which)\b/i.test(line) && !/\b(play|put on|hear|listen|start|switch)\b/i.test(line) && lines.some((command) => /^play\b/i.test(command))) {
      lines = lines.filter((command) => !/^play\b/i.test(command));
      reply.say = String(reply.say ?? "").replace(/^(Playing|Switching to)\b/i, "Listing");
    }
    chat.push({ role: "user", content: `Request: ${line}` }, { role: "assistant", content: JSON.stringify({ say: reply.say ?? "", commands: lines }) });
    if (chat.length > 12) chat.splice(0, chat.length - 12);
    if (reply.say) print(reply.say, "say");
    awaitingName = !lines.length && results.length > 0 && /\b(call|name)\b[^.?!]*\?/i.test(reply.say ?? "");
    if (!lines.length && !reply.say) print("the model had nothing to run", "dim");
    for (const command of lines) await runLine(command, true);
  };

  // One line, typed or from the model. Model lines show with ">" and can't ask the model again.
  const runLine = async (line, fromModel) => {
    print(`${fromModel ? ">" : "$"} ${/^\s*key\s+(?!remove\b)\S/i.test(line) ? "key ********" : line.length > 200 ? `${line.slice(0, 120)}... (${line.length} characters)` : line}`, "echo");
    const args = line.trim().split(/\s+/);
    let name = args.shift().toLowerCase();
    // Answering "what should I call the playlist?" needs no model: the line is the name.
    if (awaitingName && !fromModel) {
      awaitingName = false;
      if (/^(no|nah|nope|never ?mind|cancel|forget it|skip)\b/i.test(line.trim())) {
        print("okay, not saved", "dim");
        return;
      }
      if (!Object.hasOwn(commands, name) && name !== "queue") {
        const title = line.trim().replace(/^(?:(?:let'?s\s+)?(?:call|name)\s+(?:it|the playlist)|how about)\s+/i, "");
        chat.push({ role: "user", content: `Request: ${line.trim()}` }, { role: "assistant", content: JSON.stringify({ say: `Saving it as ${title}.`, commands: [`save ${title}`] }) });
        await commands.save([], `save ${title}`);
        return;
      }
    }
    // "queue smooth" and "queue undo" read naturally; "queue 1 3" means add.
    if (name === "queue") name = ["smooth", "undo"].includes(args[0]?.toLowerCase()) ? args.shift().toLowerCase() : "add";
    try {
      const sentence = Object.hasOwn(commands, name) ? (await commands[name](args, line.trim())) === ASK : true;
      if (!sentence) return;
      if (fromModel) print("skipped: not a command the console knows", "dim");
      else await ask(line.trim());
    } catch {
      print("that didn't work", "warn");
    }
  };

  const runCommand = async (text) => {
    const line = text.trim();
    if (!line || consoleBusy) return;
    if (!/^key\s+(?!remove\b)\S/i.test(line) && line.length <= 2000) history = [line, ...history.filter((old) => old !== line)].slice(0, 40);
    historyAt = -1;
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(history));
    } catch {}
    consoleBusy = true;
    consoleBox.classList.add("is-busy");
    await runLine(line, false);
    consoleBusy = false;
    consoleBox.classList.remove("is-busy");
  };

  // ---- First open: connect a model ----
  // Shown when no key is saved and no Ollama answers, until it is skipped.
  // The key goes in its own masked field, never in the command line's history.
  const setupBox = el("form", "tty-console-setup");
  setupBox.hidden = true;
  const setupKey = el("input", "tty-console-keyfield");
  setupKey.type = "password";
  setupKey.autocomplete = "off";
  setupKey.spellcheck = false;
  setupKey.placeholder = "paste an API key";
  setupKey.setAttribute("aria-label", "API key");
  const setupGo = el("button", "tty-console-button", "connect");
  setupGo.type = "submit";
  const setupSkip = el("button", "tty-console-button", "skip");
  setupSkip.type = "button";
  const setupNote = el("div", "tty-console-setup-note");
  const link = (text, href) => {
    const a = el("a", "tty-console-link", text);
    a.href = href;
    a.target = "_blank";
    a.rel = "noreferrer";
    return a;
  };
  const setupRow = el("div", "tty-console-setup-row");
  setupRow.append(setupKey, setupGo, setupSkip);
  const setupWhere = el("div", "tty-console-setup-text");
  setupWhere.append("Free keys: ", link("Groq", "https://console.groq.com/keys"), ", ", link("Google Gemini", "https://aistudio.google.com/apikey"), ", ", link("OpenRouter", "https://openrouter.ai/keys"), " or ", link("Cerebras", "https://cloud.cerebras.ai"), ". The key stays in Spotify on this computer. Your requests go to that provider.");
  setupBox.append(
    el("div", "tty-console-setup-text", "Typed commands work now (help lists them). To also type plain sentences, connect a model: paste a free API key, or skip and run Ollama on this computer."),
    setupRow,
    setupWhere,
    setupNote,
  );
  consoleBox.insertBefore(setupBox, consoleOut);

  const showSetup = (focus) => {
    setupBox.hidden = false;
    setupNote.textContent = "";
    setupKey.value = "";
    if (focus) setupKey.focus();
  };
  const hideSetup = () => {
    setupBox.hidden = true;
    setupKey.value = "";
  };
  // Check a pasted key against its provider, and keep it if it works.
  const connectKey = async (text) => {
    const provider = readKey(text);
    if (!provider) {
      setupNote.textContent = "That doesn't look like a Groq, Gemini, OpenRouter or Cerebras key. For another server, paste its address, a space, then the key.";
      if (setupBox.hidden) print(setupNote.textContent, "warn");
      return false;
    }
    setupNote.textContent = `checking with ${provider.name}...`;
    try {
      hostedModels.delete(provider.base);
      const model = pickHosted(provider, await listHosted(provider));
      if (!model) throw new Error("none");
      localStorage.setItem(KEY_KEY, JSON.stringify(provider));
      localStorage.removeItem(MODEL_KEY);
      hideSetup();
      print(`connected to ${provider.name}. Plain words go to ${model}. Try: play something chill`, "ok");
      consoleInput.focus();
      return true;
    } catch (error) {
      const why = error.status === 401 || error.status === 403 || error.status === 400 ? `${provider.name} rejected that key. Check that you copied all of it.` : error.message === "none" ? `${provider.name} lists no model this key can use.` : `Couldn't reach ${provider.name}. Check the connection and try again.`;
      setupNote.textContent = why;
      if (setupBox.hidden) print(why, "warn");
      return false;
    }
  };
  setupBox.addEventListener("submit", (event) => {
    event.preventDefault();
    if (setupKey.value.trim()) connectKey(setupKey.value);
  });
  setupSkip.addEventListener("click", () => {
    localStorage.setItem(SETUP_KEY, "skipped");
    hideSetup();
    print("skipped. Run key any time to connect a model", "dim");
    consoleInput.focus();
  });
  setupKey.addEventListener("keydown", (event) => {
    if (event.key === "Escape") closeConsole();
    event.stopPropagation(); // Keys typed here are not commands or game controls.
  });
  // Ask on opening only when nothing can answer plain words and the question wasn't skipped.
  let setupChecked = false;
  const maybeSetup = async (focus) => {
    if (setupChecked) return;
    setupChecked = true;
    if (savedKey() || localStorage.getItem(SETUP_KEY) === "skipped") return;
    try {
      await installedModels();
    } catch {
      showSetup(focus);
    }
  };

  // Where the console sits and how big, remembered between sessions.
  const DOCK_KEY = "tty-console-dock";
  const dock = { side: "bottom", bottom: 300, right: 420, open: false };
  try {
    Object.assign(dock, JSON.parse(localStorage.getItem(DOCK_KEY) ?? "{}"));
  } catch {}
  if (dock.side !== "right") dock.side = "bottom";
  const saveDock = () => {
    try {
      localStorage.setItem(DOCK_KEY, JSON.stringify(dock));
    } catch {}
  };

  // The cell the main view and the console share.
  const dockCell = () => {
    const main = document.getElementById("main-view")?.getBoundingClientRect();
    if (!main) return null;
    const pane = consoleBox.hidden ? main : consoleBox.getBoundingClientRect();
    const left = Math.min(main.left, pane.left);
    const top = Math.min(main.top, pane.top);
    return { left, top, width: Math.max(main.right, pane.right) - left, height: Math.max(main.bottom, pane.bottom) - top };
  };
  // Neither pane gets squeezed out: the main view keeps 320 by 180, the console 300 by 120.
  const dockSize = (cell) => (dock.side === "right" ? Math.max(300, Math.min(dock.right, cell.width - 328)) : Math.max(120, Math.min(dock.bottom, cell.height - 188)));

  const placeConsole = () => {
    if (consoleBox.hidden) return;
    const app = document.querySelector(".tty-app");
    if (app && consoleBox.parentElement !== app) app.append(consoleBox);
    const cell = dockCell();
    if (cell) root.style.setProperty("--tty-console-size", `${Math.round(dockSize(cell))}px`);
    root.classList.toggle("tty-console-bottom", dock.side === "bottom");
    root.classList.toggle("tty-console-right", dock.side === "right");
    dockButton.textContent = dock.side === "bottom" ? "dock right" : "dock bottom";
    dockButton.title = dock.side === "bottom" ? "Move the console beside the main view" : "Move the console under the main view";
    consolePrompt.textContent = `${userName}@spotify:~$`;
  };

  const openConsole = (focus = true) => {
    consoleBox.hidden = false;
    root.classList.add("tty-console-open");
    dock.open = true;
    saveDock();
    placeConsole();
    if (!consoleOut.childElementCount) print("Commands run on your songs: Liked Songs and the playlists you made. help lists them, or say what you want in plain words. Esc closes this.", "dim");
    if (focus) consoleInput.focus();
    maybeSetup(focus);
  };

  const closeConsole = () => {
    consoleBox.hidden = true;
    root.classList.remove("tty-console-open", "tty-console-bottom", "tty-console-right");
    dock.open = false;
    saveDock();
    consoleInput.blur();
  };

  closeButton.addEventListener("click", closeConsole);
  dockButton.addEventListener("click", () => {
    dock.side = dock.side === "bottom" ? "right" : "bottom";
    saveDock();
    placeConsole();
    consoleInput.focus();
  });

  // Resize: drag the edge that faces the main view.
  consoleGrip.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    try {
      consoleGrip.setPointerCapture(event.pointerId);
    } catch {}
    root.classList.add("tty-resizing");
    const move = (at) => {
      const cell = dockCell();
      if (!cell) return;
      if (dock.side === "right") dock.right = cell.left + cell.width - at.clientX - 4;
      else dock.bottom = cell.top + cell.height - at.clientY - 4;
      dock[dock.side] = Math.round(dockSize(cell));
      placeConsole();
    };
    const done = () => {
      consoleGrip.removeEventListener("pointermove", move);
      root.classList.remove("tty-resizing");
      saveDock();
    };
    consoleGrip.addEventListener("pointermove", move);
    consoleGrip.addEventListener("pointerup", done, { once: true });
    consoleGrip.addEventListener("pointercancel", done, { once: true });
  });

  // Move: drag the title. The right third of the cell docks it beside the
  // main view, the lower part under it. An outline shows where it will land.
  consoleBar.addEventListener("pointerdown", (event) => {
    if (event.target instanceof Element && event.target.closest("button")) return;
    event.preventDefault();
    try {
      consoleBar.setPointerCapture(event.pointerId);
    } catch {}
    const from = { x: event.clientX, y: event.clientY };
    let target = null;
    const move = (at) => {
      if (!target && Math.hypot(at.clientX - from.x, at.clientY - from.y) < 8) return;
      const cell = dockCell();
      if (!cell) return;
      target = at.clientX > cell.left + cell.width * 0.66 ? "right" : at.clientY > cell.top + cell.height * 0.5 ? "bottom" : dock.side;
      const size = target === "right" ? Math.max(300, Math.min(dock.right, cell.width - 328)) : Math.max(120, Math.min(dock.bottom, cell.height - 188));
      const box = target === "right" ? [cell.left + cell.width - size, cell.top, size, cell.height] : [cell.left, cell.top + cell.height - size, cell.width, size];
      Object.assign(dockHint.style, { left: `${box[0]}px`, top: `${box[1]}px`, width: `${box[2]}px`, height: `${box[3]}px` });
      dockHint.hidden = false;
      root.classList.add("tty-resizing");
    };
    const done = () => {
      consoleBar.removeEventListener("pointermove", move);
      dockHint.hidden = true;
      root.classList.remove("tty-resizing");
      if (target && target !== dock.side) {
        dock.side = target;
        saveDock();
        placeConsole();
      }
    };
    consoleBar.addEventListener("pointermove", move);
    consoleBar.addEventListener("pointerup", done, { once: true });
    consoleBar.addEventListener("pointercancel", done, { once: true });
  });

  prompt.removeAttribute("aria-hidden");
  prompt.setAttribute("role", "button");
  prompt.title = "Open the console (`)";
  prompt.addEventListener("click", () => (consoleBox.hidden ? openConsole() : closeConsole()));

  consoleInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      const text = consoleInput.value;
      consoleInput.value = "";
      runCommand(text);
    } else if (event.key === "c" && event.ctrlKey && asking) {
      asking.abort("stop");
    } else if (event.key === "Escape") {
      closeConsole();
    } else if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      historyAt = Math.max(-1, Math.min(history.length - 1, historyAt + (event.key === "ArrowUp" ? 1 : -1)));
      consoleInput.value = historyAt < 0 ? "" : history[historyAt];
      event.preventDefault();
    } else {
      return;
    }
    event.stopPropagation();
  });

  if (dock.open) setTimeout(() => openConsole(false), 600); // It was open last time.

  // Backtick opens the console from anywhere but a text field.
  window.addEventListener(
    "keydown",
    (event) => {
      if (event.key !== "`" || event.metaKey || event.ctrlKey || event.altKey || ownsKeys(event.target)) return;
      event.preventDefault();
      event.stopPropagation();
      openConsole();
    },
    true,
  );

  // ---- Song info: lyrics and the auto level ---------------------------------------
  //
  // Spotify still serves lyrics, usually line-synced, to this client; they
  // run along the top border. On auto the level follows the song's tempo, or
  // without analysis the lyrics' pace: wordier, faster songs play harder.

  const lyricWords = (text) =>
    String(text ?? "")
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .split(/\s+/)
      .map((word) => word.replace(/[^a-z']/g, "").replace(/^'+|'+$/g, ""))
      .filter((word) => word.length >= 2);

  const paceLevel = (lines) => {
    const timed = lines.filter((line) => Number(line.startTimeMs) > 0);
    if (timed.length < 4) return "medium";
    const words = timed.reduce((sum, line) => sum + lyricWords(line.words).length, 0);
    const minutes = (Number(timed.at(-1).startTimeMs) - Number(timed[0].startTimeMs)) / 60000;
    const perMinute = minutes > 0 ? words / minutes : 0;
    return perMinute < 90 ? "easy" : perMinute > 170 ? "hard" : "medium";
  };

  // Fetched fresh for each song; only the current one is kept.
  const loadSong = async (uri) => {
    if (!uri?.startsWith("spotify:track:")) {
      showLyrics({ synced: false, lines: [] }); // Episodes and local files.
      return;
    }
    const id = uri.split(":").pop();
    let lines = [];
    let synced = false;
    try {
      const token = S.Platform.AuthorizationAPI?.getState?.()?.token?.accessToken;
      const res = await fetch(`https://spclient.wg.spotify.com/color-lyrics/v2/track/${id}?format=json&vocalRemoval=false&market=from_token`, {
        headers: { Authorization: `Bearer ${token}`, "app-platform": "WebPlayer" },
      });
      if (res.ok) {
        const lyrics = (await res.json())?.lyrics;
        lines = lyrics?.lines ?? [];
        synced = lyrics?.syncType === "LINE_SYNCED";
      }
    } catch {
      // No lyrics for this one; the level stays medium.
    }
    const analysis = await fetchAnalysis(id);
    if (!songShapes.has(id)) keepShape(id, analysis);
    if (state().item?.uri !== uri) return; // The song changed while we waited.
    game.analysis = analysis;
    game.beatNext = -1;
    flappy.beatNext = -1;
    showLyrics({ synced, lines: lines.map((line) => ({ t: Number(line.startTimeMs) || 0, text: String(line.words ?? "").trim() })) });
    const level = analysis?.tempo ? tempoLevel(analysis.tempo) : paceLevel(lines);
    if (level !== game.autoLevel) {
      game.autoLevel = level;
      if (!game.manual) resetRun();
    }
    refreshSwitches();
  };

  // A playfield in CSS pixels: the ground's span, the pane's right edge, and
  // the ground line as the floor.
  const field = () => ({ left: ground.left * SCALE, right: ground.right * SCALE, paneRight: game.width * SCALE, floor: (ground.offsetY + GROUND_LINE) * SCALE });

  // ---- Shooter -----------------------------------------------------------------
  //
  // A side-scroller in the same pixel style (original art). Hold Up or Down to
  // fly; the ship fires on its own so Space can stay Spotify's. Enemies come
  // in from the far right, and one touching the ship pauses the song. On auto
  // the ship flies itself.

  const SHIP = [
    "##..............",
    "####............",
    ".#####..........",
    "..###########...",
    "..#######oo#####",
    "..###########...",
    ".#####..........",
    "####............",
    "##..............",
  ];
  const ALIENS = [
    {
      points: 10,
      wave: 0,
      rows: ["....####....", "..########..", ".##oo##oo##.", "############", "..##.##.##..", ".#........#."],
      step: ["..##.##.##..", "#..........#"],
    },
    {
      points: 15,
      wave: 16,
      rows: ["...####...", ".########.", "##o####o##", "##########", ".#.#..#.#.", "#.#....#.#"],
      step: [".#.#..#.#.", ".#.#..#.#."],
    },
    {
      points: 25,
      wave: 0,
      tank: true,
      rows: ["..########..", ".##########.", "###oo##oo###", "############", "############", ".##.####.##.", "##..####..##"],
      step: [".##.####.##.", ".##..##..##."],
    },
  ];
  const SHOOTER = { scale: 2, shipSpeed: 2.8, bulletSpeed: 8, top: 26, bottomPad: 10, shipOffset: 30 };
  let shooterSprites = null;
  const shooter = {
    y: 0,
    bullets: [],
    enemies: [],
    bursts: [],
    spawnIn: 0,
    fireIn: 0,
    score: 0,
    highScore: readHighScore(HIGH_SCORE_KEYS.shooter),
    up: false,
    down: false,
    time: 0,
    shot: -1,
  };
  const SHIP_W = SHIP[0].length * SHOOTER.scale;
  const SHIP_H = SHIP.length * SHOOTER.scale;

  const resetShooter = () => {
    const f = field();
    Object.assign(shooter, {
      y: (SHOOTER.top + f.floor - SHIP_H) / 2,
      bullets: [],
      enemies: [],
      bursts: [],
      spawnIn: 800,
      fireIn: 0,
      score: 0,
      up: false,
      down: false,
      time: 0,
      shot: -1,
    });
  };

  // The shooter's sky: stars at a few depths instead of clouds. Busy songs
  // stretch them into warp streaks.
  const stars = [];
  const newStar = (x, f) => ({ x, y: randomNum(16, Math.max(17, Math.round(f.floor) - 4)), depth: 0.25 + Math.random() * 0.75 });

  const updateStars = (dt) => {
    const f = field();
    if (!stars.length) for (let x = 0; x < game.width * SCALE; x += 14) stars.push(newStar(Math.random() * game.width * SCALE, f));
    const move = 1.2 * (1 + music.busy * 5) * (dt / FRAME_MS);
    for (const star of stars) {
      star.x -= move * star.depth;
      if (star.x < -40) Object.assign(star, newStar(game.width * SCALE + Math.random() * 20, f));
    }
  };

  const drawStars = (ctx, dpr) => {
    if (!stars.length) updateStars(0);
    const stretch = music.busy * 26;
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = colors.text;
    for (const star of stars) {
      const size = star.depth > 0.8 ? 2 : 1;
      ctx.globalAlpha = 0.2 + 0.5 * star.depth;
      ctx.fillRect(Math.round(star.x), Math.round(star.y), size + stretch * star.depth, size);
    }
    ctx.restore();
  };

  // With the song's analysis the gun fires in time: on whichever beat
  // division (quarter, half, whole or two beats) is closest to its rate.
  const gunSlot = (fireMs) => {
    if (music.beat < 0) return null;
    const beatMs = music.beatLen * 1000;
    const division = [0.25, 0.5, 1, 2].reduce((p, q) => (Math.abs(q * beatMs - fireMs) < Math.abs(p * beatMs - fireMs) ? q : p));
    return division >= 1 ? Math.floor(music.beat / division) : music.beat / division + Math.floor(music.phase / division);
  };

  // Enemies emerge at the end of the playfield, not the far edge of the pane,
  // and every one weaves up and down; the wave-flyer weaves the most.
  const spawnEnemy = (f, { tanks, sway }) => {
    const choices = ALIENS.map((alien, index) => ({ alien, index })).filter(({ alien }) => tanks || !alien.tank);
    const { alien, index } = choices[randomNum(0, choices.length - 1)];
    const w = alien.rows[0].length * SHOOTER.scale;
    const h = alien.rows.length * SHOOTER.scale;
    const amp = (alien.wave || randomNum(8, 16)) * sway;
    const top = SHOOTER.top + amp;
    const bottom = f.floor - SHOOTER.bottomPad - h - amp;
    const baseY = top + Math.random() * Math.max(0, bottom - top);
    shooter.enemies.push({
      alien,
      index,
      w,
      h,
      amp,
      period: randomNum(180, 320),
      phase: Math.random() * Math.PI * 2,
      x: f.right + 8,
      y: baseY,
      baseY,
      age: 0,
      dead: false,
      hit: false,
    });
  };

  const enemyY = (e, age) => e.baseY + Math.sin(age / e.period + e.phase) * e.amp;

  // Leads the nearest enemy ahead: aims where it will be when a shot arrives.
  const shooterAutopilot = (shipX, enemySpeed) => {
    const muzzle = shipX + SHIP_W;
    // An enemy about to reach the ship that the gun hasn't stopped: get out of
    // its way first, toward the side with room, and aim again after.
    const threat = shooter.enemies
      .filter((e) => !e.dead && e.x < muzzle + 90 && e.x + e.w > shipX - 4 && e.y < shooter.y + SHIP_H + 8 && e.y + e.h > shooter.y - 8)
      .sort((p, q) => p.x - q.x)[0];
    if (threat) {
      const top = SHOOTER.top + 2;
      const bottom = field().floor - SHOOTER.bottomPad - SHIP_H - 2;
      let down = threat.y + threat.h / 2 < shooter.y + SHIP_H / 2;
      if (down && shooter.y >= bottom) down = false;
      else if (!down && shooter.y <= top) down = true;
      shooter.up = !down;
      shooter.down = down;
      return;
    }
    const target = shooter.enemies.filter((e) => !e.dead && e.x + e.w > muzzle).sort((p, q) => p.x - q.x)[0];
    if (!target) {
      shooter.up = false;
      shooter.down = false;
      return;
    }
    const frames = Math.max(0, (target.x - muzzle) / (SHOOTER.bulletSpeed + enemySpeed));
    const aim = enemyY(target, target.age + frames * FRAME_MS) + target.h / 2 - SHIP_H / 2;
    shooter.up = aim < shooter.y - 2;
    shooter.down = aim > shooter.y + 2;
  };

  const shooterStep = (dt) => {
    const frames = dt / FRAME_MS;
    const f = field();
    const level = tune("shooter");
    const { enemySpeed, spawnEvery, fireMs, maxBullets } = level;
    const shipX = f.left + SHOOTER.shipOffset;
    shooter.time += dt;
    updateStars(dt);
    scrollGround((1.2 / SCALE) * frames);

    if (!game.manual) shooterAutopilot(shipX, enemySpeed);
    const direction = (shooter.down ? 1 : 0) - (shooter.up ? 1 : 0);
    shooter.y = Math.max(SHOOTER.top, Math.min(f.floor - SHOOTER.bottomPad - SHIP_H, shooter.y + direction * SHOOTER.shipSpeed * frames));

    const fire = () => shooter.bullets.push({ x: shipX + SHIP_W, y: shooter.y + SHIP_H / 2 - 1, dead: false });
    const slot = gunSlot(fireMs);
    if (slot !== null) {
      if (slot !== shooter.shot && shooter.bullets.length < maxBullets) fire();
      shooter.shot = slot;
    } else {
      shooter.fireIn -= dt;
      if (shooter.fireIn <= 0 && shooter.bullets.length < maxBullets) {
        fire();
        shooter.fireIn = fireMs;
      }
    }
    for (const bullet of shooter.bullets) bullet.x += SHOOTER.bulletSpeed * frames;

    shooter.spawnIn -= dt;
    if (shooter.spawnIn <= 0) {
      spawnEnemy(f, level);
      shooter.spawnIn = spawnEvery * (0.7 + Math.random() * 0.6);
    }
    for (const e of shooter.enemies) {
      e.x -= enemySpeed * frames;
      e.age += dt;
      e.y = enemyY(e, e.age);
    }

    for (const bullet of shooter.bullets) {
      for (const e of shooter.enemies) {
        if (bullet.dead || e.dead || !overlaps(bullet.x, bullet.y, 6, 2, e.x, e.y, e.w, e.h)) continue;
        bullet.dead = true;
        e.dead = true;
        shooter.score += e.alien.points;
        shooter.bursts.push({ x: e.x + e.w / 2, y: e.y + e.h / 2, age: 0 });
      }
    }

    // The hitboxes are inset a few pixels so a graze isn't a crash.
    for (const e of shooter.enemies) {
      if (e.dead || e.hit || !overlaps(shipX + 3, shooter.y + 3, SHIP_W - 6, SHIP_H - 6, e.x + 2, e.y + 2, e.w - 4, e.h - 4)) continue;
      if (game.manual) {
        crashGame(shooter, HIGH_SCORE_KEYS.shooter);
        return;
      }
      e.hit = true;
    }

    for (const burst of shooter.bursts) burst.age += dt;
    shooter.bullets = shooter.bullets.filter((b) => !b.dead && b.x < f.right);
    shooter.enemies = shooter.enemies.filter((e) => !e.dead && e.x + e.w > 0);
    shooter.bursts = shooter.bursts.filter((b) => b.age < 320);
  };

  const drawShooter = (ctx, dpr) => {
    const f = field();
    const shipX = f.left + SHOOTER.shipOffset;
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = colors.accent;
    for (const bullet of shooter.bullets) ctx.fillRect(Math.round(bullet.x), Math.round(bullet.y), 6, 2);
    // Aliens step on every beat, or on their own when there's no analysis.
    const step = (music.beat >= 0 ? music.beat : Math.floor(shooter.time / 400)) % 2;
    for (const e of shooter.enemies) ctx.drawImage((step ? shooterSprites.steps : shooterSprites.aliens)[e.index], Math.round(e.x), Math.round(e.y), e.w, e.h);
    // Explosions: a ring of pixels flying outward.
    ctx.fillStyle = colors.text;
    for (const burst of shooter.bursts) {
      const r = 3 + burst.age / 22;
      for (let i = 0; i < 8; i++) {
        const angle = (i * Math.PI) / 4;
        ctx.fillRect(Math.round(burst.x + Math.cos(angle) * r) - 1, Math.round(burst.y + Math.sin(angle) * r) - 1, 2, 2);
      }
    }
    ctx.drawImage(shooterSprites.ship, Math.round(shipX), Math.round(shooter.y), SHIP_W, SHIP_H);
    ctx.restore();
  };

  // Geometry in game units, re-measured every frame from Spotify's layout.
  // The canvas covers the whole player pane, which is the sky clouds and
  // pterodactyls cross. The ground (also the progress bar) only runs under
  // Spotify's progress bar in the middle.
  const ground = { left: 0, right: 0, offsetY: 0 };

  const drawHorizon = (ctx, image, from, to) => {
    if (to <= from) return;
    ctx.save();
    ctx.beginPath();
    ctx.rect(from, -HEIGHT, to - from, HEIGHT * 3);
    ctx.clip();
    game.horizonSrc.forEach((sourceX, i) => {
      ctx.drawImage(
        image, sourceX, HORIZON.spriteY, HORIZON.width * 2, HORIZON.height * 2,
        ground.left + game.horizonX + i * HORIZON.width, HORIZON.yPos, HORIZON.width, HORIZON.height,
      );
    });
    ctx.restore();
  };

  const drawObstacle = (ctx, o) => {
    const sourceWidth = o.type.width * 2;
    const sourceX = sourceWidth * o.size * (0.5 * (o.size - 1)) + o.type.spriteX + sourceWidth * o.frame;
    ctx.drawImage(sheets.text, sourceX, 2, sourceWidth * o.size, o.type.height * 2, o.x, o.y, o.width, o.type.height);
  };

  const setFont = (ctx, align) => {
    ctx.font = `${11 / SCALE}px "JetBrains Mono", Menlo, monospace`;
    ctx.textBaseline = "top";
    ctx.textAlign = align;
  };

  // Score in the game's own "HI 00123 00045" format at the pane's top right,
  // in the terminal font so it stays readable.
  const drawScore = (ctx, current, high, flashing) => {
    const pad = (n) => String(n).padStart(5, "0");
    setFont(ctx, "right");
    const text = flashing ? "     " : pad(current);
    const right = game.width - 20 / SCALE;
    const top = 24 / SCALE;
    ctx.fillStyle = colors.text;
    ctx.fillText(text, right, top);
    if (high) {
      ctx.fillStyle = colors.dim;
      ctx.fillText(`HI ${pad(high)}  `, right - ctx.measureText(text).width, top);
    }
  };

  const drawHint = (ctx, text, y = 48) => {
    setFont(ctx, "center");
    ctx.fillStyle = colors.dim;
    ctx.fillText(text, (ground.left + ground.right) / 2, y);
  };

  // GAME OVER and the restart icon over the ground, drawn larger to stay legible.
  const drawGameOver = (ctx, top = 34) => {
    const zoom = 0.9 / SCALE;
    const center = (ground.left + ground.right) / 2;
    const textW = GAME_OVER.textWidth * zoom;
    const textH = GAME_OVER.textHeight * zoom;
    ctx.drawImage(sheets.text, GAME_OVER.textX, GAME_OVER.textY, GAME_OVER.textWidth * 2, GAME_OVER.textHeight * 2, center - textW / 2, top, textW, textH);
    const iconW = GAME_OVER.restartWidth * zoom;
    const iconH = GAME_OVER.restartHeight * zoom;
    ctx.drawImage(sheets.text, GAME_OVER.restartX, GAME_OVER.restartY, GAME_OVER.restartWidth * 2, GAME_OVER.restartHeight * 2, center - iconW / 2, top + 30, iconW, iconH);
    setFont(ctx, "left");
    ctx.fillStyle = colors.dim;
    ctx.fillText("space or \u2191 to restart", center + iconW / 2 + 14 / SCALE, top + 30 + iconH / 2 - 6 / SCALE);
  };

  const drawGround = (ctx, playhead) => {
    // The ground doubles as the progress bar: played in the accent color.
    drawHorizon(ctx, sheets.accent, ground.left, playhead);
    drawHorizon(ctx, sheets.dim, playhead, ground.right);
  };

  const draw = (ctx, playhead, now, dpr) => {
    ctx.clearRect(0, 0, game.width, game.height);
    ctx.save();
    ctx.translate(0, ground.offsetY);
    if (game.kind === "shooter") drawStars(ctx, dpr);
    else for (const cloud of game.clouds) {
      ctx.drawImage(sheets.cloud, CLOUD.spriteX, 2, CLOUD.width * 2, CLOUD.height * 2, cloud.x, cloud.y, CLOUD.width, CLOUD.height);
    }

    if (game.kind === "flappy") {
      // Middle of flappy's arena, in the game units this pass is drawn in.
      const middle = (FLAPPY.ceiling + arena().floor) / 2 / SCALE - ground.offsetY;
      drawFlyby(ctx);
      drawPipes(ctx, dpr);
      drawGround(ctx, playhead);
      drawBird(ctx, dpr);
      if (game.manual && game.crashed) drawGameOver(ctx, middle - 30);
      else if (game.manual && !flappy.started) drawHint(ctx, "\u2191 flap", middle - 8);
      ctx.restore();
      if (game.manual) drawScore(ctx, flappy.score, flappy.highScore, false);
      return;
    }

    if (game.kind === "shooter") {
      const middle = (FLAPPY.ceiling + field().floor) / 2 / SCALE - ground.offsetY;
      drawGround(ctx, playhead);
      drawShooter(ctx, dpr);
      if (game.manual && game.crashed) drawGameOver(ctx, middle - 30);
      else if (game.manual && shooter.time < GAME.clearTime) drawHint(ctx, "\u2191 \u2193 move   it fires on its own", middle - 8);
      ctx.restore();
      if (game.manual) drawScore(ctx, shooter.score, shooter.highScore, false);
      return;
    }

    drawFlyby(ctx);
    drawGround(ctx, playhead);
    // Pterodactyls fly the whole pane; cacti only show where there's ground.
    for (const o of game.obstacles) if (o.type.type === "pterodactyl") drawObstacle(ctx, o);
    ctx.save();
    ctx.beginPath();
    ctx.rect(ground.left, -HEIGHT, ground.right - ground.left, HEIGHT * 3);
    ctx.clip();
    for (const o of game.obstacles) if (o.type.type !== "pterodactyl") drawObstacle(ctx, o);
    ctx.restore();
    const t = game.trex;
    const width = t.ducking ? TREX.widthDuck : TREX.width;
    const frameX = ANIM[t.status].frames[t.frame] ?? 0;
    const sx = TREX.spriteX + frameX * 2;
    const nod = (t.status === "running" || t.status === "jumping") && !t.ducking ? music.nod : 0;
    if (nod) {
      const [rows, cols] = [TREX.headRows, TREX.headX];
      ctx.drawImage(sheets.text, sx, 2 + rows * 2, width * 2, (TREX.height - rows) * 2, t.x, t.y + rows, width, TREX.height - rows);
      ctx.drawImage(sheets.text, sx, 2, cols * 2, rows * 2, t.x, t.y, cols, rows);
      ctx.drawImage(sheets.text, sx + cols * 2, 2, (width - cols) * 2, rows * 2, t.x + cols, t.y + nod, width - cols, rows);
    } else {
      ctx.drawImage(sheets.text, sx, 2, width * 2, TREX.height * 2, t.x, t.y, width, TREX.height);
    }
    if (game.manual && game.crashed) drawGameOver(ctx);
    if (game.manual && !game.crashed && game.time < GAME.clearTime) drawHint(ctx, "\u2191 jump   \u2193 duck");
    ctx.restore();
    if (game.manual) {
      // Flashes every 100 points, like the game.
      const since = now - game.flashFrom;
      drawScore(ctx, score(), game.highScore, since < 1500 && Math.floor(since / 250) % 2 === 0);
    }
  };

  // Scatter clouds across the sky on first load instead of waiting for them
  // to drift in from the right.
  const seedClouds = () => {
    for (let x = randomNum(0, CLOUD.maxGap); x < game.width; x += randomNum(CLOUD.minGap, CLOUD.maxGap) * 1.5) {
      game.clouds.push({ x, y: cloudY(), gap: randomNum(CLOUD.minGap, CLOUD.maxGap) });
    }
  };

  const canvas = el("canvas", "tty-runner");
  canvas.setAttribute("aria-hidden", "true");
  const ctx = canvas.getContext("2d");
  let lastFrame = 0;
  let lastDraw = 0;

  const frame = (now) => {
    requestAnimationFrame(frame);
    const pane = document.querySelector(":is([data-testid=now-playing-bar])");
    const bar = document.querySelector("[data-testid=now-playing-bar] [data-testid=playback-progressbar]");
    if (!pane || !bar || !sheets || !birdSprites || !shooterSprites || !ctx) return;
    if (game.view === "compact") return;
    if (canvas.parentElement !== pane) pane.prepend(canvas);

    const dpr = window.devicePixelRatio || 1;
    const paneRect = pane.getBoundingClientRect();
    const barRect = bar.getBoundingClientRect();
    if (canvas.width !== Math.round(paneRect.width * dpr) || canvas.height !== Math.round(paneRect.height * dpr)) {
      canvas.width = Math.round(paneRect.width * dpr);
      canvas.height = Math.round(paneRect.height * dpr);
    }
    game.width = paneRect.width / SCALE;
    game.height = paneRect.height / SCALE;
    ground.left = (barRect.left - paneRect.left) / SCALE;
    ground.right = (barRect.right - paneRect.left) / SCALE;
    ground.offsetY = (barRect.top + barRect.height / 2 - paneRect.top) / SCALE - GROUND_LINE;
    while (game.horizonSrc.length < Math.ceil((ground.right - ground.left) / HORIZON.width) + 1) game.horizonSrc.push(randomHorizon());
    // After switching games, redo the clouds once the pane has finished resizing.
    if (now >= game.reseedAt) {
      game.clouds = [];
      game.reseedAt = Infinity;
    }
    if (!game.clouds.length) seedClouds();

    const s = state();
    const playing = s.isPaused === false;
    const track = s.item?.uri ?? s.item?.name ?? "";
    if (track !== game.track) {
      game.track = track;
      game.analysis = null;
      showLyrics(null);
      loadSong(s.item?.uri);
      resetAll(); // Every song starts a fresh run, like a new level.
    }
    // Resumed from Spotify's own play button after a crash: new run. Spotify
    // takes a few frames to report the crash's pause, so wait to see it first.
    if (game.crashed && !playing) game.pauseSeen = true;
    if (game.crashed && playing && game.pauseSeen) restart();

    const dt = lastFrame ? Math.min(250, now - lastFrame) : 0;
    lastFrame = now;

    const fraction = s.duration ? Math.min(1, Math.max(0, position(s) / s.duration)) : 0;
    game.fraction = fraction;
    const songTime = position(s) / 1000;
    // A seek: re-find the next beat on the course.
    if (Math.abs(songTime - game.lastSongTime) > 1.5) {
      game.beatNext = -1;
      flappy.beatNext = -1;
    }
    game.lastSongTime = songTime;
    updateMusic(songTime, dt, playing);
    updateLyrics(position(s), fraction);
    const playhead = ground.left + fraction * (ground.right - ground.left);
    const active = playing && !game.crashed && !reduceMotion;
    // The games run in steps of at most one 60fps frame. A slow frame (a busy
    // app, one of Spotify's heavier views) is split into several, so jumps
    // and flaps keep pace with obstacles placed from the song's clock; one
    // long step let them fall behind and the autopilot miss.
    const run = (stepFn) => {
      const steps = Math.max(1, Math.ceil(dt / FRAME_MS));
      const sub = dt / steps;
      for (let i = steps - 1; i >= 0; i--) {
        game.lastSongTime = songTime - (i * sub) / 1000;
        stepFn(sub, now - i * sub);
        if (game.crashed) break;
      }
      game.lastSongTime = songTime;
    };
    if (game.kind === "flappy") {
      if (active) run(flappyStep);
      else if (now - lastDraw < 100) return;
    } else if (game.kind === "shooter") {
      if (active) run(shooterStep);
      else if (now - lastDraw < 100) return;
    } else {
      // On auto he rides the playhead, starting a few pixels in so the ground
      // shows behind his tail (his outline is drawn in the background color).
      game.trex.x = game.manual ? ground.left + PLAY_X : Math.max(ground.left + 8, Math.min(ground.right - TREX.width, playhead - TREX_FRONT));
      if (active) {
        run(step);
      } else {
        if (!game.crashed) idle(now);
        // Nothing moves while paused except the odd blink.
        if (now - lastDraw < 100) return;
      }
    }

    lastDraw = now;
    ctx.setTransform(dpr * SCALE, 0, 0, dpr * SCALE, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    draw(ctx, playhead, now, dpr);
  };

  requestAnimationFrame(frame);

  // ---- Game mode ----------------------------------------------------------------

  // game / mode / level switches live on the player pane's top border, like a
  // status line. The active choice is filled in; on auto the level follows the
  // song, so that switch just shows what it picked.
  const makeSwitch = (label, options, onPick) => {
    const wrap = el("div", "tty-mode");
    wrap.setAttribute("role", "group");
    wrap.setAttribute("aria-label", label);
    const group = el("div", "tty-mode-options");
    const buttons = options.map(([value, text, short, title]) => {
      const button = el("button", "tty-mode-option", text);
      button.type = "button";
      button.title = title;
      button.dataset.value = value;
      button.dataset.short = short;
      button.addEventListener("click", () => {
        if (button.disabled) return;
        onPick(value);
        button.blur(); // So the keys go to the game, not this button.
      });
      return button;
    });
    group.append(...buttons);
    wrap.append(el("span", "tty-mode-label", label), group);
    const select = (value) => {
      for (const button of buttons) button.setAttribute("aria-pressed", String(button.dataset.value === value));
    };
    const setDisabled = (disabled, title) => {
      wrap.classList.toggle("tty-mode--disabled", disabled);
      for (const button of buttons) {
        button.disabled = disabled;
        if (title) button.title = title;
      }
    };
    return { wrap, select, setDisabled, buttons };
  };

  const gameSwitch = makeSwitch(
    "game",
    [
      ["dino", "dino", "dino", "The Chrome dino runner"],
      ["flappy", "flappy", "flap", "Fly through the pipes"],
      ["shooter", "shooter", "shoot", "Side-scrolling shooter"],
    ],
    (kind) => setGame(kind, game.manual),
  );
  const modeSwitch = makeSwitch(
    "mode",
    [
      ["auto", "watch", "watch", "Watch: the game plays itself along with the song"],
      ["play", "play", "play", "You play. \u2191 jumps or flaps, \u2193 ducks, the shooter moves with \u2191\u2193. Crashing pauses the song; space resumes."],
    ],
    (value) => setGame(game.kind, value === "play"),
  );
  const levelSwitch = makeSwitch(
    "level",
    [
      ["easy", "easy", "e", "Easy"],
      ["medium", "med", "m", "Medium: each game's normal pace"],
      ["hard", "hard", "h", "Hard"],
    ],
    (value) => setLevel(value),
  );
  const lookSwitch = makeSwitch(
    "look",
    [
      ["terminal", "terminal", "term", "The terminal look everywhere"],
      ["blue", "blue", "blue", "The terminal look in cream on deep blue"],
      ["spotify", "spotify", "spot", "Spotify's normal look; only the player bar stays terminal"],
    ],
    (value) => setLook(value),
  );
  const viewSwitch = makeSwitch(
    "games",
    [
      ["games", "on", "on", "The tall player bar with the games"],
      ["compact", "off", "off", "A regular-size player bar, no games"],
    ],
    (value) => setView(value),
  );
  const levelTitles = levelSwitch.buttons.map((button) => button.title);

  const refreshSwitches = () => {
    lookSwitch.select(game.look);
    viewSwitch.select(game.view);
    gameSwitch.select(game.kind);
    modeSwitch.select(game.manual ? "play" : "auto");
    levelSwitch.select(level());
    // On watch the level follows the song's pace, so the switch only shows up in play.
    levelSwitch.wrap.hidden = !game.manual;
    levelSwitch.buttons.forEach((button, i) => (button.title = levelTitles[i]));
  };

  const resetAll = () => {
    game.crashed = false;
    resetRun();
    resetFlappy();
    resetShooter();
  };

  const setGame = (kind, manual) => {
    if (kind !== game.kind || manual !== game.manual) {
      game.kind = kind;
      game.manual = manual;
      resetAll();
      try {
        localStorage.setItem(GAME_KEY, kind);
      } catch {
        // Storage unavailable; the game resets to dino next launch.
      }
    }
    refreshSwitches();
  };

  const remember = (key, value) => {
    try {
      localStorage.setItem(key, value);
    } catch {
      // Storage unavailable; this resets next launch.
    }
  };

  const setLook = (look) => {
    game.look = look;
    root.classList.toggle("tty-spotify", look === "spotify");
    root.classList.toggle("tty-blue", look === "blue");
    remember(LOOK_KEY, look);
    if (sheet.complete) buildSprites(); // Recolor the games for this look.
    refreshSwitches();
  };

  // Compact hands the keys back to Spotify and hides the games.
  const setView = (view) => {
    if (view === game.view) return;
    game.view = view;
    root.classList.toggle("tty-compact", view === "compact");
    remember(VIEW_KEY, view);
    if (view === "compact") {
      setGame(game.kind, false);
    } else {
      game.reseedAt = performance.now() + 350; // New sky once the pane has grown.
      resetAll();
    }
    refreshSwitches();
  };

  const setLevel = (value) => {
    if (value === game.level) return;
    game.level = value;
    try {
      localStorage.setItem(LEVEL_KEY, value);
    } catch {
      // Storage unavailable; the level resets to medium next launch.
    }
    resetAll();
    refreshSwitches();
  };

  // Pick up the last level and game. Mode always starts on auto, so a game
  // left on play can't pause the song unannounced when Spotify opens.
  let savedGame = "dino";
  let savedLook = "terminal";
  let savedView = "games";
  try {
    if (["spotify", "blue"].includes(localStorage.getItem(LOOK_KEY))) savedLook = localStorage.getItem(LOOK_KEY);
    if (localStorage.getItem(VIEW_KEY) === "compact") savedView = "compact";
    const savedLevel = localStorage.getItem(LEVEL_KEY);
    if (savedLevel && LEVELS.dino[savedLevel]) game.level = savedLevel;
    const lastGame = localStorage.getItem(GAME_KEY);
    if (lastGame && LEVELS[lastGame]) savedGame = lastGame;
  } catch {
    // Storage unavailable; start on dino, medium.
  }
  setGame(savedGame, false);
  setLook(savedLook);
  setView(savedView);

  // Text fields, menus, lists and dialogs keep their own arrow keys.
  const OWN_KEYS = "input, textarea, select, [contenteditable]:not([contenteditable='false']), [role=menu], [role=listbox], [role=grid], [role=treegrid], [role=dialog]";
  const ownsKeys = (target) => target instanceof Element && Boolean(target.closest(OWN_KEYS));

  // While you're playing, the arrow keys belong to the game: Up jumps or flaps,
  // Down ducks. Space stays Spotify's play/pause, and resuming after a crash
  // starts a new run. Keys in text fields, menus and lists are left alone.
  // The shooter flies while Up or Down is held.
  const shooterKey = (event) => {
    const isUp = event.code === "ArrowUp";
    const isDown = event.code === "ArrowDown";
    if (!isUp && !isDown) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const pressed = event.type === "keydown";
    if (pressed && !event.repeat && game.crashed) {
      if (isUp) restart();
      return;
    }
    if (pressed && !event.repeat && state().isPaused) {
      if (isUp) player.resume?.();
      return;
    }
    if (isUp) shooter.up = pressed;
    if (isDown) shooter.down = pressed;
  };

  const onKey = (event) => {
    if (!game.manual || event.metaKey || event.ctrlKey || event.altKey || ownsKeys(event.target)) return;
    if (game.kind === "shooter") return shooterKey(event);
    const isJump = event.code === "ArrowUp";
    const isDuck = event.code === "ArrowDown" && game.kind === "dino";
    if (!isJump && !isDuck) return;
    event.preventDefault();
    event.stopImmediatePropagation();

    if (game.kind === "flappy") {
      if (event.type === "keyup" || event.repeat) return;
      if (game.crashed) restart();
      else if (state().isPaused) player.resume?.();
      else flap();
      return;
    }

    const t = game.trex;
    if (event.type === "keyup") {
      if (isJump) endJump();
      if (isDuck) {
        keys.duck = false;
        t.speedDrop = false;
        duck(false);
      }
      return;
    }
    if (event.repeat) return;
    if (game.crashed) {
      if (isJump) restart();
    } else if (state().isPaused) {
      if (isJump) player.resume?.();
    } else if (isJump) {
      startJump();
    } else {
      keys.duck = true;
      if (t.jumping) {
        t.speedDrop = true;
        t.velocity = 1;
      } else {
        duck(true);
      }
    }
  };

  window.addEventListener("keydown", onKey, true);
  window.addEventListener("keyup", onKey, true);

  // ---- Spotify's controls, on the top border -------------------------------------
  //
  // In the games view the right side belongs to the up-next pane, so the queue,
  // devices, miniplayer, full screen and volume controls live up here as
  // switches. Each one clicks Spotify's own button (hidden, not removed), so
  // they behave exactly like the originals.

  const SPOTIFY_BUTTONS = [
    ["queue", "queue", "q", "Queue", '[data-testid="control-button-queue"]'],
    ["devices", "devices", "dev", "Connect to a device", ".tty-extra button:not([data-testid])"],
    ["mini", "mini", "mini", "Miniplayer", '[data-testid="pip-toggle-button"]'],
    ["full", "full", "full", "Full screen", '[data-testid="fullscreen-mode-button"]'],
  ];
  const spotifyButton = (value) => document.querySelector(SPOTIFY_BUTTONS.find(([v]) => v === value)[4]);

  const refreshSpotifyButtons = () => {
    borrowIcons();
    for (const button of showSwitch.buttons) {
      const original = spotifyButton(button.dataset.value);
      button.disabled = !original || original.disabled;
      button.setAttribute("aria-pressed", String(original?.getAttribute("aria-pressed") === "true"));
    }
  };

  const showSwitch = makeSwitch(
    "show",
    SPOTIFY_BUTTONS.map(([value, text, short, title]) => [value, text, short, title]),
    (value) => {
      spotifyButton(value)?.click();
      setTimeout(refreshSpotifyButtons, 150);
    },
  );
  showSwitch.wrap.classList.add("tty-mode--spotify");

  const volumeWrap = el("div", "tty-mode tty-mode--spotify");
  volumeWrap.setAttribute("role", "group");
  volumeWrap.setAttribute("aria-label", "volume");
  const muteButton = el("button", "tty-vol-mute", "vol");
  muteButton.type = "button";
  muteButton.title = "Mute";
  const volumeBar = el("div", "tty-mode-options tty-vol");
  volumeBar.tabIndex = 0;
  volumeBar.setAttribute("role", "slider");
  volumeBar.setAttribute("aria-label", "Volume");
  volumeBar.setAttribute("aria-valuemin", "0");
  volumeBar.setAttribute("aria-valuemax", "100");
  const volumeCells = Array.from({ length: 10 }, () => el("span", "tty-vol-cell"));
  volumeBar.append(...volumeCells);
  volumeWrap.append(muteButton, volumeBar);

  const currentVolume = () => {
    const v = S.Platform.PlaybackAPI?._volume;
    return typeof v === "number" ? v : 0;
  };
  const showVolume = (v = currentVolume()) => {
    const percent = Math.round(v * 100);
    volumeCells.forEach((cell, i) => cell.classList.toggle("is-on", i < Math.round(v * 10)));
    volumeBar.setAttribute("aria-valuenow", String(percent));
    volumeBar.title = `Volume ${percent}%`;
    muteButton.textContent = v === 0 ? "mute" : "vol";
    muteButton.title = v === 0 ? "Unmute" : "Mute";
  };
  const setVolume = (v) => {
    const clamped = Math.round(Math.min(1, Math.max(0, v)) * 100) / 100;
    S.Platform.PlaybackAPI?.setVolume?.(clamped);
    showVolume(clamped);
  };
  // Snaps to the cells: the first cell is 10%, and left of it is silence.
  const volumeAt = (event) => {
    const r = volumeBar.getBoundingClientRect();
    const ratio = (event.clientX - r.left) / r.width;
    return ratio < 0.03 ? 0 : Math.ceil(ratio * 10) / 10;
  };
  volumeBar.addEventListener("pointerdown", (event) => {
    volumeBar.setPointerCapture(event.pointerId);
    setVolume(volumeAt(event));
  });
  volumeBar.addEventListener("pointermove", (event) => {
    if (volumeBar.hasPointerCapture(event.pointerId)) setVolume(volumeAt(event));
  });
  volumeBar.addEventListener("pointerup", () => volumeBar.blur());
  volumeBar.addEventListener("wheel", (event) => {
    event.preventDefault();
    setVolume(currentVolume() + (event.deltaY < 0 ? 0.05 : -0.05));
  }, { passive: false });
  volumeBar.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    event.stopPropagation();
    setVolume(currentVolume() + (event.key === "ArrowRight" ? 0.1 : -0.1));
  });
  muteButton.addEventListener("click", () => {
    document.querySelector('[data-testid="volume-bar-toggle-mute-button"]')?.click();
    setTimeout(showVolume, 150);
    muteButton.blur();
  });

  // Look and games are set once and forgotten, so they live in a small menu behind
  // one settings button. It opens upward, closes on a pick, Esc or a click elsewhere.
  const settingsWrap = el("div", "tty-mode tty-settings");
  const settingsButton = el("button", "tty-settings-button", "\u2699 settings");
  settingsButton.type = "button";
  settingsButton.title = "Look and games";
  settingsButton.setAttribute("aria-haspopup", "true");
  settingsButton.setAttribute("aria-expanded", "false");
  const settingsMenu = el("div", "tty-settings-menu");
  settingsMenu.hidden = true;
  settingsMenu.setAttribute("role", "group");
  settingsMenu.setAttribute("aria-label", "Settings");
  settingsMenu.append(lookSwitch.wrap, viewSwitch.wrap);
  settingsWrap.append(settingsButton, settingsMenu);
  const openSettings = (open) => {
    settingsMenu.hidden = !open;
    settingsButton.setAttribute("aria-expanded", String(open));
    settingsWrap.classList.toggle("is-open", open);
  };
  settingsButton.addEventListener("click", () => {
    openSettings(settingsMenu.hidden);
    settingsButton.blur();
  });
  for (const button of [...lookSwitch.buttons, ...viewSwitch.buttons]) button.addEventListener("click", () => openSettings(false));
  document.addEventListener("pointerdown", (event) => {
    if (!settingsMenu.hidden && !settingsWrap.contains(event.target)) openSettings(false);
  }, true);
  window.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !settingsMenu.hidden) openSettings(false);
  }, true);

  // Queue, devices, miniplayer and full screen wear Spotify's own icons, copied from
  // its hidden buttons. The word stays as a fallback if an icon can't be found.
  showSwitch.wrap.classList.add("tty-show");
  for (const button of showSwitch.buttons) {
    const word = el("span", "tty-show-word", button.textContent);
    button.textContent = "";
    button.append(word);
    button.setAttribute("aria-label", button.title);
  }
  const borrowIcons = () => {
    for (const button of showSwitch.buttons) {
      if (button.querySelector(".tty-show-icon")) continue;
      const icon = spotifyButton(button.dataset.value)?.querySelector("svg");
      if (!icon) continue;
      const copy = icon.cloneNode(true);
      copy.removeAttribute("class");
      copy.classList.add("tty-show-icon");
      copy.setAttribute("aria-hidden", "true");
      button.prepend(copy);
      button.classList.add("has-icon");
    }
  };

  const gamesBar = el("div", "tty-switchbar tty-switchbar--games");
  gamesBar.append(gameSwitch.wrap, modeSwitch.wrap, levelSwitch.wrap);
  const settingsBar = el("div", "tty-switchbar tty-switchbar--settings");
  settingsBar.append(settingsWrap, showSwitch.wrap, volumeWrap);

  const TIGHT_WIDTH = 1280; // Matches the narrow-window rule in user.css.

  const placeSwitches = () => {
    const pane = document.querySelector(":is([data-testid=now-playing-bar])");
    if (!pane) return;
    for (const bar of [settingsBar, gamesBar, lyricBar]) if (bar.parentElement !== pane) pane.append(bar);
    // Room between the pane title and the right edge, less a gap between bars.
    const room = pane.clientWidth - 96 - 14 - 24;
    // Shrinks in steps when the window is narrow: labels go first, then the
    // options switch to short names.
    for (const step of ["", "tty-switchbar--compact", "tty-switchbar--compact tty-switchbar--tight"]) {
      settingsBar.className = `tty-switchbar tty-switchbar--settings ${step}`.trim();
      gamesBar.className = `tty-switchbar tty-switchbar--games ${step}`.trim();
      const used = settingsBar.offsetWidth + (game.view === "compact" ? 0 : gamesBar.offsetWidth);
      if (used <= room) break;
    }
    // The lyric line takes whatever border is left between the two bars.
    const from = settingsBar.offsetLeft + settingsBar.offsetWidth + 12;
    const to = gamesBar.offsetLeft - 12;
    lyricBar.style.left = `${from}px`;
    lyricBar.style.width = `${Math.max(0, to - from)}px`;
    lyricBar.hidden = to - from < 80;
    // Both side panes get one width: the narrower side's, less a gap from
    // the song controls, at most 560px. Spotify's two side columns differ by
    // a few pixels, and matching panes is the point.
    const sides = [".tty-left", ".tty-right"].map((q) => document.querySelector(q));
    if (sides.every(Boolean)) {
      const inner = (node) => {
        const cs = getComputedStyle(node);
        return node.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      };
      // A narrow window (user.css switches layout at the same width): the panes
      // stop following Spotify's 30% columns, which starve the timeline, and
      // scale with the window instead, from 188px at Spotify's 800px minimum.
      const tight = window.innerWidth <= TIGHT_WIDTH;
      const width = tight
        ? Math.max(180, Math.min(sideCap, Math.round(188 + (window.innerWidth - 800) * 0.315)))
        : Math.max(200, Math.min(sideCap, ...sides.map((side) => inner(side) - 24)));
      if (pane.style.getPropertyValue("--tty-side-width") !== `${width}px`) pane.style.setProperty("--tty-side-width", `${width}px`);
    }
  };

  window.addEventListener("resize", placeSwitches);

  // ---- Bar: a small window that stays on top ---------------------------------------
  //
  // Spotify's window can't get narrower than 800px, which is most of a laptop
  // screen. The bar is a second, always-on-top window (Chrome's document
  // picture-in-picture, the same thing Spotify's miniplayer uses) that you can
  // drag to an edge. Wider than tall, it lays out as a strip: song, controls,
  // timeline, the next song. Taller than wide, as a column: cover, song,
  // controls, up next and a console line. Resizing it switches between the two.
  //
  // What Chrome allows, measured on a 1728 by 1084 screen: 240 by 52 at the
  // smallest, 80% of the screen's width and about 82% of its height at the
  // largest. A page can only open one on a click or a key, can't place it,
  // and loses it when the page reloads. Spotify's miniplayer uses the same
  // slot, so opening one closes the other.

  const BAR_KEY = "tty-bar-shape";
  let barShape = localStorage.getItem(BAR_KEY) === "tall" ? "tall" : "long";
  let barWin = null;
  let barParts = null;
  let barCommandFrom = -1; // Where the console's output stood when the bar sent its last line.

  const BAR_VARS = ["--spice-text", "--spice-subtext", "--spice-main", "--spice-player", "--spice-button", "--spice-button-active", "--spice-rgb-text", "--spice-rgb-subtext", "--tty-line", "--tty-label", "--tty-rule", "--tty-hover"];
  const BAR_CSS = `
    @import url("https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;700&display=swap");
    * { box-sizing: border-box; }
    html, body { margin: 0; height: 100%; overflow: hidden; }
    body { font: 11px/1.3 var(--bar-font); color: var(--spice-text); background: var(--spice-player); user-select: none; }
    button { font: inherit; color: inherit; background: none; border: 0; padding: 0; cursor: pointer; }
    .bar { height: 100%; display: flex; gap: 8px; padding: 6px 8px; box-shadow: inset 0 0 0 1px var(--tty-line); }
    .is-spotify .bar { box-shadow: none; }
    .cover { flex: none; background: rgba(var(--spice-rgb-text), 0.08) center / cover no-repeat; }
    .song { min-width: 0; display: flex; flex-direction: column; justify-content: center; }
    .title, .artist, .next-title { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
    .title { font-weight: 700; }
    .artist, .times, .label, .facts, .answer { color: var(--spice-subtext); }
    .label { color: var(--tty-label); }
    .controls { flex: none; display: flex; align-items: center; gap: 4px; }
    .controls button { width: 28px; height: 28px; display: grid; place-items: center; color: var(--spice-text); }
    .controls button:hover { color: var(--spice-button-active); }
    .controls button.play { color: var(--spice-button); }
    .controls svg { width: 16px; height: 16px; fill: currentColor; }
    .timeline { min-width: 0; display: flex; align-items: center; gap: 6px; }
    .track { position: relative; flex: 1; height: 12px; cursor: pointer; }
    .track::before, .fill { content: ""; position: absolute; left: 0; top: 5px; height: 2px; }
    .track::before { right: 0; background: var(--tty-rule); }
    .fill { background: var(--spice-button); }
    .times { flex: none; font-variant-numeric: tabular-nums; }
    .up, .next { min-width: 0; }
    .row { display: flex; gap: 6px; width: 100%; text-align: left; padding: 2px 0; }
    .row:hover { background: var(--tty-hover); }
    .num { flex: none; color: var(--tty-label); }
    .row .title { font-weight: 400; flex: 1; }
    .line { display: flex; gap: 6px; align-items: center; border-top: 1px solid var(--tty-rule); padding-top: 6px; }
    .line input { flex: 1; min-width: 0; font: inherit; color: var(--spice-text); background: transparent; border: 0; outline: none; }
    .answer { overflow: auto; user-select: text; }
    .answer { border-top: 1px solid var(--tty-rule); padding-top: 4px; }
    .answer div { white-space: pre-wrap; overflow-wrap: anywhere; }
    .row .facts { flex: none; }

    /* Long: one row. Pieces drop out as the strip gets shorter. */
    .is-long .bar { flex-direction: row; align-items: center; }
    .is-long .cover { height: 100%; aspect-ratio: 1; max-height: 56px; }
    .is-long .song { flex: 0 1 260px; }
    .is-long .timeline { flex: 1 1 200px; }
    .is-long .next { flex: 0 1 240px; display: flex; flex-direction: column; justify-content: center; }
    .is-long .up, .is-long .line, .is-long .answer, .is-long .facts { display: none; }
    .is-long.is-narrow .next { display: none; }
    .is-long.is-cramped .times, .is-long.is-cramped .cover { display: none; }

    /* Tall: one column. */
    .is-tall .bar { flex-direction: column; }
    .is-tall .cover { width: 100%; aspect-ratio: 1; max-height: 40%; align-self: center; }
    .is-tall .controls { justify-content: center; }
    .is-tall .next { display: none; }
    .is-tall .up { flex: 1 1 0; overflow: auto; }
    .is-tall .answer { flex: 0 1 auto; max-height: 35%; }
    .is-tall.is-short .cover { display: none; }
  `;

  // Spotify's own icons, copied from its buttons, so the bar matches the player.
  const barIcon = (testid) => {
    const icon = document.querySelector(`[data-testid=${testid}] svg`)?.cloneNode(true);
    icon?.removeAttribute("class");
    return icon ?? document.createTextNode(testid === "control-button-skip-back" ? "<" : testid === "control-button-skip-forward" ? ">" : "||");
  };
  const clock = (ms) => {
    const s = Math.max(0, Math.floor(ms / 1000));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  };
  const imageUrl = (item) => {
    const images = item?.images ?? [];
    const uri = (images.find((image) => image.label === "standard") ?? images[0])?.url ?? "";
    return uri.startsWith("spotify:image:") ? `https://i.scdn.co/image/${uri.slice(14)}` : uri;
  };

  const buildBar = (win) => {
    const doc = win.document;
    doc.title = "Spotify bar";
    const style = doc.createElement("style");
    style.textContent = BAR_CSS;
    doc.head.append(style);
    const make = (tag, className, text) => {
      const node = doc.createElement(tag);
      if (className) node.className = className;
      if (text) node.textContent = text;
      return node;
    };
    const parts = { doc, play: "" };
    const bar = make("div", "bar");
    parts.cover = make("div", "cover");
    const song = make("div", "song");
    parts.title = make("div", "title");
    parts.artist = make("div", "artist");
    parts.facts = make("div", "facts");
    song.append(parts.title, parts.artist, parts.facts);
    const controls = make("div", "controls");
    const back = make("button");
    back.title = "Previous";
    back.append(barIcon("control-button-skip-back"));
    parts.playButton = make("button", "play");
    parts.playButton.title = "Play or pause (space)";
    const forward = make("button");
    forward.title = "Next";
    forward.append(barIcon("control-button-skip-forward"));
    controls.append(back, parts.playButton, forward);
    // Each one clicks Spotify's own button, like the switches on the border.
    const press = (testid) => document.querySelector(`[data-testid=${testid}]`)?.click();
    back.addEventListener("click", () => press("control-button-skip-back"));
    forward.addEventListener("click", () => press("control-button-skip-forward"));
    parts.playButton.addEventListener("click", () => press("control-button-playpause"));
    const timeline = make("div", "timeline");
    parts.at = make("span", "times");
    parts.track = make("div", "track");
    parts.fill = make("div", "fill");
    parts.track.append(parts.fill);
    parts.length = make("span", "times");
    timeline.append(parts.at, parts.track, parts.length);
    parts.track.addEventListener("click", (event) => {
      const r = parts.track.getBoundingClientRect();
      const duration = state().item?.duration?.milliseconds ?? 0;
      if (duration) player.seekTo(Math.round(((event.clientX - r.left) / r.width) * duration));
    });
    const next = make("div", "next");
    parts.nextTitle = make("div", "next-title");
    next.append(make("span", "label", "next"), parts.nextTitle);
    parts.up = make("div", "up");
    parts.answer = make("div", "answer");
    const line = make("label", "line");
    parts.input = make("input");
    parts.input.type = "text";
    parts.input.spellcheck = false;
    parts.input.placeholder = "find, mix, smooth...";
    parts.input.setAttribute("aria-label", "Command");
    line.append(make("span", "label", "$"), parts.input);
    parts.input.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" || consoleBusy) return;
      const text = parts.input.value;
      parts.input.value = "";
      barCommandFrom = consoleOut.childElementCount;
      runCommand(text);
    });
    // Space plays and pauses, as in Spotify's own miniplayer, outside the command line.
    doc.addEventListener("keydown", (event) => {
      if (event.key !== " " || event.target === parts.input) return;
      event.preventDefault();
      press("control-button-playpause");
    });
    bar.append(parts.cover, song, controls, timeline, next, parts.up, parts.answer, line);
    doc.body.append(bar);
    return parts;
  };

  // The console's answer to the bar's last line, copied over. Song rows stay
  // clickable: a click on the copy clicks the console's own row.
  const showBarAnswer = (parts) => {
    if (barCommandFrom < 0) {
      parts.answer.hidden = true;
      return;
    }
    const rows = [...consoleOut.children].slice(Math.min(barCommandFrom, consoleOut.childElementCount)).filter((row) => !row.classList.contains("is-echo")).slice(-30);
    const signature = rows.map((row) => row.textContent).join("\n");
    parts.answer.hidden = !rows.length && !consoleBusy;
    if (parts.answer.dataset.signature === signature) return;
    parts.answer.dataset.signature = signature;
    parts.answer.replaceChildren(
      ...rows.map((row) => {
        if (row.tagName !== "BUTTON") {
          const copy = parts.doc.createElement("div");
          copy.textContent = row.textContent;
          return copy;
        }
        // A song: number, name and artist cut to one line, tempo and key at the end.
        const copy = parts.doc.createElement("button");
        copy.className = "row";
        const part = (className, text) => {
          const node = parts.doc.createElement("span");
          node.className = className;
          node.textContent = text;
          return node;
        };
        const text = (q) => row.querySelector(q)?.textContent.trim() ?? "";
        const name = text(".tty-console-name");
        const by = text(".tty-console-artist");
        copy.title = by ? `Add to the queue: ${name} - ${by}` : `Add to the queue: ${name}`;
        copy.append(part("num", text(".tty-console-num").padStart(2, "0")), part("title", by ? `${name} · ${by}` : name), part("facts", [text(".tty-queue-bpm"), text(".tty-queue-key")].filter(Boolean).join(" ")));
        copy.addEventListener("click", () => row.click());
        return copy;
      }),
    );
    parts.answer.scrollTop = parts.answer.scrollHeight;
  };

  const renderBar = () => {
    const win = barWin;
    const parts = barParts;
    if (!win || win.closed || !parts) return;
    const doc = parts.doc;
    // The look: the same colors and font as the main window.
    const look = getComputedStyle(root);
    for (const name of BAR_VARS) {
      const value = look.getPropertyValue(name);
      if (doc.documentElement.style.getPropertyValue(name) !== value) doc.documentElement.style.setProperty(name, value);
    }
    const font = getComputedStyle(document.body).fontFamily;
    if (doc.documentElement.style.getPropertyValue("--bar-font") !== font) doc.documentElement.style.setProperty("--bar-font", font);
    // The shape: whichever way the window is longer, and what fits.
    const w = win.innerWidth;
    const h = win.innerHeight;
    const long = w >= h;
    const shape = long ? "long" : "tall";
    const classes = `is-${shape}${root.classList.contains("tty-spotify") ? " is-spotify" : ""}${long && w < 760 ? " is-narrow" : ""}${long && w < 460 ? " is-cramped" : ""}${!long && h < 420 ? " is-short" : ""}`;
    if (doc.documentElement.className !== classes) doc.documentElement.className = classes;
    if (shape !== barShape) {
      barShape = shape;
      try {
        localStorage.setItem(BAR_KEY, shape);
      } catch {}
    }

    const s = state();
    const item = s.item;
    const title = item?.name ?? "nothing playing";
    if (parts.title.textContent !== title) parts.title.textContent = title;
    const artists = (item?.artists ?? []).map((artist) => artist.name).join(", ");
    if (parts.artist.textContent !== artists) parts.artist.textContent = artists;
    parts.title.title = artists ? `${title} - ${artists}` : title;
    const facts = songFacts(item?.uri);
    const factText = facts ? `${Math.round(facts[0])} bpm  ${facts[1]}` : "";
    if (parts.facts.textContent !== factText) parts.facts.textContent = factText;
    const cover = imageUrl(item);
    if (parts.coverUrl !== cover) {
      parts.coverUrl = cover;
      parts.cover.style.backgroundImage = cover ? `url("${cover}")` : "";
    }
    const play = s.isPaused === false ? "pause" : "play";
    if (parts.play !== play) {
      parts.play = play;
      parts.playButton.replaceChildren(barIcon("control-button-playpause"));
    }
    const duration = item?.duration?.milliseconds ?? 0;
    const at = Math.min(duration, position(s));
    parts.fill.style.width = duration ? `${(at / duration) * 100}%` : "0";
    const atText = clock(at);
    if (parts.at.textContent !== atText) parts.at.textContent = atText;
    const lengthText = clock(duration);
    if (parts.length.textContent !== lengthText) parts.length.textContent = lengthText;

    const items = upcoming().slice(0, 12);
    const nextText = items[0] ? `${items[0].name ?? ""}${items[0].artists?.length ? ` · ${items[0].artists[0].name}` : ""}` : "nothing up next";
    if (parts.nextTitle.textContent !== nextText) parts.nextTitle.textContent = nextText;
    if (!long) {
      const signature = items.map((next) => next.uid ?? next.uri).join("|");
      if (parts.up.dataset.signature !== signature) {
        parts.up.dataset.signature = signature;
        const heading = doc.createElement("div");
        heading.className = "label";
        heading.textContent = "up next";
        parts.up.replaceChildren(
          heading,
          ...items.map((next, i) => {
            const row = doc.createElement("button");
            row.className = "row";
            row.title = `Play ${next.name ?? ""}`;
            const num = doc.createElement("span");
            num.className = "num";
            num.textContent = String(i + 1).padStart(2, "0");
            const name = doc.createElement("span");
            name.className = "title";
            name.textContent = next.name ?? "";
            row.append(num, name);
            row.addEventListener("click", () => S.Platform.PlayerAPI?.skipTo?.({ uid: next.uid, uri: next.uri }));
            return row;
          }),
        );
      }
      showBarAnswer(parts);
    }
  };

  // The bar keeps its own clock: the bar stays on screen while Spotify's
  // window is hidden, and a hidden page's main loop only runs every 2 seconds.
  const barLoop = async (win) => {
    while (barWin === win && !win.closed) {
      renderBar();
      await nap(250);
    }
  };

  const BAR_SIZE = {
    long: () => ({ width: Math.round(screen.availWidth * 0.8), height: 56 }),
    tall: () => ({ width: 240, height: Math.round(screen.availHeight * 0.82) }),
  };

  // Opens the bar. With a shape, at that shape's size; without one, where you left it.
  const openBar = async (shape) => {
    if (!("documentPictureInPicture" in window)) return "this version of Spotify can't open a bar window";
    const size = BAR_SIZE[shape ?? barShape]();
    let win;
    try {
      win = await window.documentPictureInPicture.requestWindow({ ...size, preferInitialWindowPlacement: Boolean(shape) });
    } catch {
      return "the bar opens on a click or a key. Press the bar button on the border, or type bar again";
    }
    barWin = win;
    barParts = buildBar(win);
    barButton.setAttribute("aria-pressed", "true");
    win.addEventListener("pagehide", () => {
      if (barWin !== win) return;
      barWin = null;
      barParts = null;
      barButton.setAttribute("aria-pressed", "false");
    });
    barLoop(win);
    return "";
  };
  const closeBar = () => barWin?.close();

  const barButton = el("button", "tty-settings-button tty-bar-button", "bar");
  barButton.type = "button";
  barButton.title = "Open the bar: a small window that stays on top. Drag it to an edge";
  barButton.setAttribute("aria-pressed", "false");
  barButton.addEventListener("click", () => {
    barButton.blur();
    if (barWin && !barWin.closed) closeBar();
    else openBar();
  });
  settingsBar.insertBefore(barButton, volumeWrap);

  // ---- Listening stats on Home -----------------------------------------------------
  //
  // Spotify doesn't give this client listening minutes or top tracks (its Web
  // API answers it with rate limits), so the theme keeps its own tally in
  // localStorage from the day it's installed: time played today and this
  // month, and this month's plays per song and artist. A play counts after 30
  // seconds, like a Spotify stream. Until this month has a few plays, the top
  // lists come from the player's recent history (its last ~50 tracks).

  const STATS_KEY = "tty-stats";
  const PLAY_MS = 30000;
  const dayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const monthKey = (d = new Date()) => dayKey(d).slice(0, 7);

  const loadStats = () => {
    try {
      const saved = JSON.parse(localStorage.getItem(STATS_KEY) ?? "null");
      if (saved?.v === 1) return saved;
    } catch {
      // Unreadable; start a fresh tally.
    }
    return { v: 1, since: dayKey(), days: {}, months: {} };
  };
  const stats = loadStats();
  const session = { ms: 0, songs: 0 };
  const listen = { uri: null, ms: 0, counted: false, lastAt: 0 };
  let statsDirty = false;
  let statsSavedAt = Date.now();

  const saveStats = () => {
    statsSavedAt = Date.now();
    if (!statsDirty) return;
    // Only today and this month are shown, so only they are kept.
    for (const day of Object.keys(stats.days)) if (day !== dayKey()) delete stats.days[day];
    for (const month of Object.keys(stats.months)) if (month !== monthKey()) delete stats.months[month];
    try {
      localStorage.setItem(STATS_KEY, JSON.stringify(stats));
      statsDirty = false;
    } catch {
      // Storage full or blocked; keep counting in memory.
    }
  };
  window.addEventListener("beforeunload", saveStats);

  // ---- Listening log ----
  // One row per song when it ends: how much was heard, whether it finished or was
  // skipped, seeks, what played before it and where it came from. Kept in this
  // page's IndexedDB on this computer, nowhere else. It feeds the log command now,
  // and later the DJ (a skip right after a blend is a bad sign) and taste.
  let logDb = null;
  const openLog = () =>
    (logDb ??= new Promise((resolve, reject) => {
      const req = indexedDB.open("tty-log", 2);
      // Version 2 adds the transitions of loaded sets, one row per pair.
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains("plays")) req.result.createObjectStore("plays", { autoIncrement: true });
        if (!req.result.objectStoreNames.contains("sets")) req.result.createObjectStore("sets", { autoIncrement: true });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    }));
  const addLog = (row) =>
    openLog()
      .then((db) => db.transaction("plays", "readwrite").objectStore("plays").add(row))
      .catch(() => {}); // No storage: the log just doesn't grow.
  const addSetLog = (row) =>
    openLog()
      .then((db) => db.transaction("sets", "readwrite").objectStore("sets").add(row))
      .catch(() => {});
  const readLog = (limit = 200) =>
    openLog()
      .then(
        (db) =>
          new Promise((resolve) => {
            const rows = [];
            const req = db.transaction("plays").objectStore("plays").openCursor(null, "prev");
            req.onsuccess = () => {
              const cursor = req.result;
              if (!cursor || rows.length >= limit) return resolve(rows);
              rows.push(cursor.value);
              cursor.continue();
            };
            req.onerror = () => resolve(rows);
          }),
      )
      .catch(() => []);
  // A song that reaches its last 40 seconds, or 85% of its length, finished: Mix
  // blends leave a song up to 35 seconds early, and that isn't a skip.
  const FINISH_MS = 40000;
  const logEntry = { uri: null };
  const closeLogEntry = () => {
    const e = logEntry;
    if (!e.uri || !e.duration || e.heard < 2000) return;
    const finished = e.position >= e.duration - FINISH_MS || e.position >= e.duration * 0.85;
    addLog({
      uri: e.uri, name: e.name, artists: e.artists, duration: e.duration,
      heard: Math.round(e.heard), at: Math.round(e.position), end: finished ? "finished" : "skipped",
      seeks: e.seeks, before: e.before, context: e.context, from: e.provider,
      started: e.started, hour: new Date(e.started).getHours(),
    });
  };
  const trackLog = (s, dt) => {
    const item = s.item;
    const uri = item?.uri ?? null;
    const position = (s.positionAsOfTimestamp ?? 0) + (s.isPaused ? 0 : Date.now() - (s.timestamp ?? Date.now()));
    if (uri !== logEntry.uri) {
      const before = logEntry.uri;
      closeLogEntry();
      Object.assign(logEntry, {
        uri, name: item?.name ?? "", artists: (item?.artists ?? []).map((a) => a.name).join(", "),
        duration: item?.duration?.milliseconds ?? item?.metadata?.duration ?? 0,
        heard: 0, position, seeks: 0, before, context: s.context?.uri ?? null, provider: item?.provider ?? null, started: Date.now(), tickAt: Date.now(),
      });
      return;
    }
    if (!uri) return;
    // A jump the clock can't explain is a seek. Use the real time since the last
    // tick: a hidden window ticks about once a minute.
    const now = Date.now();
    const elapsed = Math.min(90000, now - (logEntry.tickAt ?? now));
    logEntry.tickAt = now;
    const expected = logEntry.position + (s.isPaused ? 0 : elapsed);
    if (Math.abs(position - expected) > 4000) logEntry.seeks += 1;
    logEntry.position = position;
    if (s.isPaused === false) logEntry.heard += elapsed;
  };
  // No row on reload or quit: the song in progress didn't end, so it's neither finished nor skipped.

  // Called every tick: adds the time since the last one while something plays.
  const countListening = (s) => {
    const now = Date.now();
    const item = s.item;
    const dt = listen.lastAt ? Math.min(2600, now - listen.lastAt) : 0;
    listen.lastAt = now;
    trackLog(s, dt);
    if ((item?.uri ?? null) !== listen.uri) {
      Object.assign(listen, { uri: item?.uri ?? null, ms: 0, counted: false });
      loadRecent();
      setTimeout(loadRecent, 2000);
    }
    if (s.isPaused === false && item?.uri && dt) {
      const month = (stats.months[monthKey()] ??= { ms: 0, plays: 0, tracks: {}, artists: {} });
      const artist = item.artists?.[0]?.name ?? "";
      const track = (month.tracks[item.uri] ??= { name: item.name ?? "", artist, ms: 0, plays: 0 });
      const byArtist = artist ? (month.artists[artist] ??= { ms: 0, plays: 0 }) : null;
      session.ms += dt;
      listen.ms += dt;
      month.ms += dt;
      track.ms += dt;
      if (byArtist) byArtist.ms += dt;
      stats.days[dayKey()] = (stats.days[dayKey()] ?? 0) + dt;
      if (!listen.counted && listen.ms >= PLAY_MS) {
        listen.counted = true;
        session.songs++;
        month.plays++;
        track.plays++;
        if (byArtist) byArtist.plays++;
      }
      statsDirty = true;
    }
    if (now - statsSavedAt > 10000) saveStats();
  };

  // The player's recent history, for the top lists while this month's tally
  // is still thin. It reloads whenever the player says the history changed,
  // on every track change as a backup (the history can lag the switch by a
  // moment), and every few minutes regardless.
  let recent = [];
  let recentAt = 0;
  let recentLoads = 0;
  const loadRecent = async () => {
    recentAt = Date.now();
    const load = ++recentLoads;
    try {
      const items = (await S.Platform.PlayHistoryAPI?.getContents?.())?.items ?? [];
      if (load === recentLoads) recent = items; // A newer load wins.
    } catch {
      // Keep the last list.
    }
  };
  try {
    S.Platform.PlayHistoryAPI?.getEvents?.()?.addListener?.("update", () => loadRecent());
  } catch {
    // No history events on this version; the track-change reload covers it.
  }

  const minutes = (ms) => Math.floor(ms / 60000);
  const hoursMinutes = (ms) => {
    const m = minutes(ms);
    return m < 60 ? `${m} min` : `${Math.floor(m / 60)}h ${m % 60}m`;
  };
  const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

  const statsRows = () => {
    const month = stats.months[monthKey()] ?? { ms: 0, plays: 0, tracks: {}, artists: {} };
    const monthName = MONTHS[new Date().getMonth()];
    const day = Number(stats.since.slice(8));
    const suffix = day % 10 === 1 && day !== 11 ? "st" : day % 10 === 2 && day !== 12 ? "nd" : day % 10 === 3 && day !== 13 ? "rd" : "th";
    // In the month the tally started, say so: the total isn't the whole month.
    const since = stats.since.slice(0, 7) === monthKey() ? `since the ${day}${suffix}` : "this month";
    const byPlays = (p, q) => q[1].plays - p[1].plays || q[1].ms - p[1].ms;
    let songs = Object.values(month.tracks).filter((t) => t.plays > 0).sort((p, q) => q.plays - p.plays || q.ms - p.ms).slice(0, 3).map((t) => [t.name, t.artist, `${t.plays}x`]);
    let songsTitle = `top songs · ${monthName}`;
    if (songs.length < 3) {
      // Before the current song, which the now-playing pane already shows.
      songsTitle = "recently played";
      const current = state().item?.uri;
      songs = recent.filter((t) => t.uri !== current).slice(0, 3).map((t) => [t.name ?? "", t.artists?.[0]?.name ?? "", ""]);
    }
    let artists = Object.entries(month.artists).filter(([, a]) => a.plays > 0).sort(byPlays).slice(0, 3).map(([name, a]) => [name, "", `${a.plays} play${a.plays === 1 ? "" : "s"}`]);
    let artistsTitle = `top artists · ${monthName}`;
    if (artists.length < 3) {
      artistsTitle = "top artists · recent";
      const counts = new Map();
      for (const t of recent) {
        const name = t.artists?.[0]?.name;
        if (name) counts.set(name, (counts.get(name) ?? 0) + 1);
      }
      artists = [...counts].sort((p, q) => q[1] - p[1]).slice(0, 3).map(([name, n]) => [name, "", `${n} of ${recent.length}`]);
    }
    return {
      cards: [
        ["session", hoursMinutes(session.ms), `${session.songs} song${session.songs === 1 ? "" : "s"}`],
        ["today", hoursMinutes(stats.days[dayKey()] ?? 0), ""],
        [monthName, `${minutes(month.ms).toLocaleString()} min`, `${month.plays} play${month.plays === 1 ? "" : "s"} · ${since}`],
      ],
      lists: [
        [songsTitle, songs],
        [artistsTitle, artists],
      ],
    };
  };

  const renderStats = () => {
    const home = document.querySelector('[data-testid="home-page"]');
    if (!home) return;
    if (Date.now() - recentAt > 5 * 60000) loadRecent();
    let block = home.querySelector(":scope > .tty-stats");
    if (!block) {
      block = el("section", "tty-stats");
      block.setAttribute("aria-label", "Listening stats");
      home.prepend(block);
    }
    const rows = statsRows();
    const signature = JSON.stringify(rows);
    if (block.dataset.signature === signature) return;
    block.dataset.signature = signature;

    const out = document.createDocumentFragment();
    for (const [label, value, note] of rows.cards) {
      const card = el("div", "tty-stats-card");
      card.append(el("div", "tty-stats-label", label), el("div", "tty-stats-value", value), el("div", "tty-stats-note", note || " "));
      out.append(card);
    }
    for (const [title, items] of rows.lists) {
      const list = el("div", "tty-stats-list");
      list.append(el("div", "tty-stats-label", title));
      const ol = el("ol");
      if (!items.length) ol.append(el("li", "tty-stats-empty", "nothing yet"));
      items.forEach(([name, by, count], i) => {
        const li = el("li");
        li.title = by ? `${name} - ${by}` : name;
        li.append(el("span", "tty-stats-num", String(i + 1).padStart(2, "0")), el("span", "tty-stats-name", name));
        if (by) li.append(el("span", "tty-stats-by", by));
        if (count) li.append(el("span", "tty-stats-count", count));
        ol.append(li);
      });
      list.append(ol);
      out.append(list);
    }
    block.replaceChildren(out);
  };

  // ---- Loop -------------------------------------------------------------------

  const tick = () => {
    const s = state();
    root.classList.toggle("tty-playing", s.isPaused === false);
    renderPrompt();
    countListening(s);
    renderStats();
    placeSwitches();
    placeQueue();
    renderQueue();
    placeConsole();
    refreshSpotifyButtons();
    if (!volumeBar.matches(":active")) showVolume();
  };

  // The tick also counts listening time, so it has to keep running while Spotify is
  // in the background, where ordinary timers slow to about one a minute.
  (async () => {
    for (;;) {
      tick();
      await nap(document.hidden ? 2000 : 500);
    }
  })();
})();
