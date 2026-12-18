/* daivyOS: a tiny retro desktop. No build step, no dependencies. */
(() => {
  "use strict";

  const GH_USER = "daivy";

  // ---------- helpers ----------
  const $ = (sel, el = document) => el.querySelector(sel);
  const esc = (s) =>
    String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const isMobile = () => matchMedia("(max-width: 640px)").matches;
  const coarse = () => matchMedia("(pointer: coarse)").matches;

  async function gh(path) {
    const key = "gh:" + path;
    const cached = sessionStorage.getItem(key);
    if (cached) return JSON.parse(cached);
    const res = await fetch("https://api.github.com/" + path, { headers: { Accept: "application/vnd.github+json" } });
    if (!res.ok) throw new Error("GitHub " + res.status);
    const data = await res.json();
    try { sessionStorage.setItem(key, JSON.stringify(data)); } catch {}
    return data;
  }
  const getUser = () => gh("users/" + GH_USER);
  const getRepos = () =>
    gh(`users/${GH_USER}/repos?sort=pushed&per_page=50`).then((rs) => rs.filter((r) => !r.fork && !r.archived));

  // ---------- pixel icons (16x16) ----------
  const svg = (body) => `<svg viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true">${body}</svg>`;
  const ICONS = {
    note: svg('<path fill="#fff" stroke="#000" d="M3.5 1.5h7l2 2v11h-9z"/><path fill="#808080" d="M5 5h6v1H5zM5 7h6v1H5zM5 9h6v1H5zM5 11h4v1H5z"/>'),
    folder: svg('<path fill="#f8d775" stroke="#000" d="M1.5 3.5h5l1 1.5h7v8.5h-13z"/><path fill="#fff3c4" d="M2 6h12v1H2z"/>'),
    repo: svg('<path fill="#9cc4f2" stroke="#000" d="M1.5 3.5h5l1 1.5h7v8.5h-13z"/><path fill="#1f4fa8" d="M6 8h1v1H6zM5 9h1v1H5zM6 10h1v1H6zM9 8h1v1H9zM10 9h1v1h-1zM9 10h1v1H9z"/>'),
    terminal: svg('<rect x="1.5" y="2.5" width="13" height="11" fill="#000" stroke="#808080"/><path fill="#3f3" d="M3 5h1v1H3zM4 6h1v1H4zM3 7h1v1H3zM6 8h4v1H6z"/>'),
    trash: svg('<path fill="#d4d0c8" stroke="#000" d="M3.5 5.5h9l-1 9h-7z"/><path fill="#d4d0c8" stroke="#000" d="M2.5 3.5h11v2h-11zM6.5 1.5h3v2h-3z"/><path stroke="#808080" d="M6 7v6M8 7v6M10 7v6"/>'),
    monitor: svg('<rect x="1.5" y="1.5" width="13" height="10" fill="#d4d0c8" stroke="#000"/><rect x="3" y="3" width="10" height="7" fill="#1f4fa8"/><path fill="#fff" d="M4 4h2v1H4z"/><path fill="#808080" stroke="#000" d="M4.5 12.5h7v2h-7z"/>'),
    web: svg('<path fill="#fff" stroke="#000" d="M3.5 1.5h7l2 2v11h-9z"/><circle cx="8" cy="9" r="3" fill="#8ab4f8"/><path fill="#202124" d="M7 8h1v1H7zM9 8h1v1H9z"/>'),
    github: svg('<circle cx="8" cy="8" r="6.5" fill="#24292f"/><path fill="#fff" d="M5 5h1v1h1v1h2V6h1V5h1v3h-1v1H9v1h1v2H9v-2H7v2H6v-1H5V9h1V8H5z"/>'),
    trophy: svg('<path fill="#f8d775" stroke="#000" d="M4.5 1.5h7v4c0 2-1.5 3.5-3.5 3.5S4.5 7.5 4.5 5.5z"/><path fill="none" stroke="#000" d="M4.5 3.5h-2v1c0 1 1 2 2 2M11.5 3.5h2v1c0 1-1 2-2 2"/><path fill="#fff6c9" d="M6 3h1v3H6z"/><path fill="#c9a227" stroke="#000" d="M7.5 9.5h1v2h-1zM5.5 11.5h5v3h-5z"/>'),
    power: svg('<circle cx="8" cy="9" r="5" fill="none" stroke="#000" stroke-width="2"/><path fill="#d4d0c8" d="M6 2h4v5H6z"/><path fill="#c00" d="M7 1h2v7H7z"/>'),
  };

  // ---------- window manager ----------
  const desktop = $("#desktop");
  const tasks = $("#tasks");
  const wins = new Map(); // key -> { el, task, app, cleanup }
  let zTop = 10;
  let cascade = 0;

  function openApp(id, opts = {}) {
    const app = APPS[id];
    if (!app) return null;
    const key = opts.key || id;
    if (wins.has(key)) {
      const w = wins.get(key);
      w.el.hidden = false;
      focus(key);
      return w;
    }
    closeStart();

    const el = document.createElement("div");
    el.className = "window bevel-out";
    el.setAttribute("role", "dialog");
    el.innerHTML = `
      <div class="titlebar">
        <span class="t-icon">${opts.icon || app.icon}</span>
        <span class="t-title"></span>
        <div class="t-btns">
          <button class="bevel-out" data-act="min" aria-label="Minimize">_</button>
          <button class="bevel-out" data-act="max" aria-label="Maximize">□</button>
          <button class="bevel-out" data-act="close" aria-label="Close">×</button>
        </div>
      </div>
      <div class="win-body"></div>
      <div class="grip"></div>`;
    const title = opts.title || app.title;
    $(".t-title", el).textContent = title;
    el.setAttribute("aria-label", title);

    const vw = desktop.clientWidth;
    const vh = desktop.clientHeight;
    const w = Math.min(app.w || 420, vw - 16);
    const h = Math.min(app.h || 300, vh - 16);
    const step = (cascade++ % 8) * 26;
    el.style.width = w + "px";
    el.style.height = h + "px";
    el.style.left = clamp(Math.round((vw - w) / 2) - 80 + step, 4, Math.max(4, vw - w - 4)) + "px";
    el.style.top = clamp(Math.round((vh - h) / 2) - 60 + step, 4, Math.max(4, vh - h - 4)) + "px";
    desktop.appendChild(el);

    const task = document.createElement("button");
    task.className = "task btn bevel-out";
    task.type = "button";
    task.innerHTML = `${opts.icon || app.icon}<span></span>`;
    $("span", task).textContent = title;
    tasks.appendChild(task);

    const rec = { el, task, app, cleanup: null };
    wins.set(key, rec);

    // wiring
    el.addEventListener("pointerdown", () => focus(key));
    $(".t-btns", el).addEventListener("click", (e) => {
      const act = e.target.closest("button")?.dataset.act;
      if (act === "close") closeWin(key);
      if (act === "min") minimize(key);
      if (act === "max") el.classList.toggle("max");
    });
    $(".titlebar", el).addEventListener("dblclick", (e) => {
      if (!e.target.closest("button")) el.classList.toggle("max");
    });
    task.addEventListener("click", () => {
      if (el.hidden || !el.classList.contains("active")) {
        el.hidden = false;
        focus(key);
      } else minimize(key);
    });
    makeDraggable(el);
    makeResizable(el);

    rec.cleanup = app.render($(".win-body", el), { ...opts, key, close: () => closeWin(key), el }) || null;
    focus(key);
    if (wins.size >= 5) unlock("juggler");
    return rec;
  }

  function focus(key) {
    const rec = wins.get(key);
    if (!rec) return;
    for (const [k, r] of wins) {
      const on = k === key;
      r.el.classList.toggle("active", on);
      r.task.classList.toggle("active", on);
    }
    rec.el.style.zIndex = ++zTop;
    rec.app.onFocus?.(rec.el);
  }

  function minimize(key) {
    const rec = wins.get(key);
    if (!rec) return;
    rec.el.hidden = true;
    rec.el.classList.remove("active");
    rec.task.classList.remove("active");
  }

  function closeWin(key) {
    const rec = wins.get(key);
    if (!rec) return;
    if (typeof rec.cleanup === "function") rec.cleanup();
    rec.el.remove();
    rec.task.remove();
    wins.delete(key);
  }

  function makeDraggable(el) {
    const bar = $(".titlebar", el);
    bar.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || e.target.closest("button") || el.classList.contains("max") || isMobile()) return;
      const startX = e.clientX - el.offsetLeft;
      const startY = e.clientY - el.offsetTop;
      bar.setPointerCapture(e.pointerId);
      const move = (ev) => {
        const x = clamp(ev.clientX - startX, 80 - el.offsetWidth, desktop.clientWidth - 80);
        const y = clamp(ev.clientY - startY, 0, desktop.clientHeight - 24);
        el.style.left = x + "px";
        el.style.top = y + "px";
      };
      const up = () => {
        bar.removeEventListener("pointermove", move);
        bar.removeEventListener("pointerup", up);
        bar.removeEventListener("pointercancel", up);
      };
      bar.addEventListener("pointermove", move);
      bar.addEventListener("pointerup", up);
      bar.addEventListener("pointercancel", up);
    });
  }

  function makeResizable(el) {
    const grip = $(".grip", el);
    grip.addEventListener("pointerdown", (e) => {
      e.stopPropagation();
      const sx = e.clientX, sy = e.clientY;
      const sw = el.offsetWidth, sh = el.offsetHeight;
      grip.setPointerCapture(e.pointerId);
      const move = (ev) => {
        el.style.width = Math.max(220, sw + ev.clientX - sx) + "px";
        el.style.height = Math.max(120, sh + ev.clientY - sy) + "px";
      };
      const up = () => {
        grip.removeEventListener("pointermove", move);
        grip.removeEventListener("pointerup", up);
      };
      grip.addEventListener("pointermove", move);
      grip.addEventListener("pointerup", up);
    });
  }

  // Icon grid used on the desktop and inside folder windows.
  // items: [{ label, icon, open() }]
  function iconGrid(container, items) {
    container.innerHTML = "";
    for (const item of items) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "icon";
      b.setAttribute("role", "listitem");
      b.innerHTML = `${item.icon}<span></span>`;
      $("span", b).textContent = item.label;
      b.title = item.hint || item.label;
      b.addEventListener("click", (e) => {
        container.querySelectorAll(".icon.selected").forEach((x) => x.classList.remove("selected"));
        b.classList.add("selected");
        if (coarse()) item.open();
        item.onSelect?.();
        e.stopPropagation();
      });
      b.addEventListener("dblclick", () => !coarse() && item.open());
      b.addEventListener("keydown", (e) => e.key === "Enter" && (e.preventDefault(), item.open()));
      container.appendChild(b);
    }
  }

  // ---------- apps ----------
  const notepad = (body, html) => {
    body.innerHTML = `<div class="menubar"><span>File</span><span>Edit</span><span>Help</span></div>
      <div class="paper bevel-in" tabindex="0">${html}</div>`;
    return $(".paper", body);
  };

  const fmtDate = (s) => new Date(s).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });

  const APPS = {
    about: {
      title: "about.txt - Notepad",
      label: "about.txt",
      icon: ICONS.note,
      w: 460,
      h: 340,
      render(body) {
        const paper = notepad(body, "Loading about.txt…");
        getUser()
          .then((u) => {
            const links = [`<a href="${esc(u.html_url)}" target="_blank" rel="noopener">github.com/${esc(u.login)}</a>`];
            if (u.blog) {
              const href = /^https?:\/\//.test(u.blog) ? u.blog : "https://" + u.blog;
              links.push(`<a href="${esc(href)}" target="_blank" rel="noopener">${esc(u.blog)}</a>`);
            }
            paper.innerHTML = `<img class="avatar" src="${esc(u.avatar_url)}&s=144" alt="">` +
              `<p>Hi, I'm ${esc(u.name || u.login)}.</p>` +
              (u.bio ? `<p>${esc(u.bio)}</p>` : "") +
              (u.location ? `<p>Location: ${esc(u.location)}</p>` : "") +
              `<p>${u.public_repos} public repos · ${u.followers} followers</p>` +
              `<p>${links.join("<br>")}</p>` +
              `<p>Open "Projects" on the desktop to see what I'm building,\nor poke around. There are things to find.</p>`;
          })
          .catch(() => {
            paper.innerHTML = `<p>Hi, I'm Daivy.</p><p>GitHub didn't answer just now, but you can find me at\n<a href="https://github.com/${GH_USER}" target="_blank" rel="noopener">github.com/${GH_USER}</a>.</p>`;
          });
      },
    },

    projects: {
      title: "C:\\Projects",
      label: "Projects",
      icon: ICONS.folder,
      w: 480,
      h: 340,
      render(body) {
        body.innerHTML = `<div class="addressbar">Address <div class="field bevel-in">C:\\Projects</div></div>
          <div class="folder bevel-in" role="list"><div class="note">Asking GitHub…</div></div>
          <div class="statusbar"><div class="bevel-in st-left"></div><div class="bevel-in st-right">github.com/${GH_USER}</div></div>`;
        const folder = $(".folder", body);
        const left = $(".st-left", body);
        getRepos()
          .then((repos) => {
            if (!repos.length) {
              folder.innerHTML = `<div class="note">Nothing public yet. Check back soon.</div>`;
              left.textContent = "0 object(s)";
              return;
            }
            iconGrid(folder, repos.map((r) => ({
              label: r.name,
              icon: ICONS.repo,
              hint: r.description || r.name,
              onSelect: () => (left.textContent = r.description || r.name),
              open: () => openApp("repo", { key: "repo:" + r.name, title: r.name, repo: r }),
            })));
            left.textContent = `${repos.length} object(s)`;
          })
          .catch(() => {
            folder.innerHTML = `<div class="note">GitHub isn't answering (rate limit?). See <a href="https://github.com/${GH_USER}?tab=repositories" target="_blank" rel="noopener">my repos</a> directly.</div>`;
            left.textContent = "Error";
          });
      },
    },

    repo: {
      title: "Project",
      icon: ICONS.repo,
      w: 380,
      h: 300,
      hidden: true,
      render(body, { repo: r }) {
        const rows = [
          ["Language", r.language || "-"],
          ["Stars", `★ ${r.stargazers_count}`],
          ["Forks", r.forks_count],
          ["Updated", fmtDate(r.pushed_at)],
          ["Created", fmtDate(r.created_at)],
        ];
        body.innerHTML = `<div class="repo">
          <div class="repo-head">${ICONS.repo}<div><h2></h2><div class="desc"></div></div></div>
          <dl class="bevel-in">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join("")}</dl>
          <div class="actions">
            ${r.homepage ? `<a class="btn bevel-out" href="${esc(r.homepage)}" target="_blank" rel="noopener">Visit site</a>` : ""}
            <a class="btn bevel-out" href="${esc(r.html_url)}" target="_blank" rel="noopener">Open on GitHub</a>
          </div></div>`;
        $("h2", body).textContent = r.name;
        $(".desc", body).textContent = r.description || "No description. Mysterious.";
      },
    },

    terminal: {
      title: "Terminal",
      label: "Terminal",
      icon: ICONS.terminal,
      w: 540,
      h: 340,
      render(body, ctx) {
        body.innerHTML = `<div class="term"><div class="out"></div><div class="line"><span class="p">daivy@os:~$</span><input aria-label="Terminal input" autocomplete="off" autocapitalize="off" spellcheck="false"></div></div>`;
        const term = $(".term", body);
        const out = $(".out", body);
        const input = $("input", body);
        const history = [];
        let hi = 0;
        const print = (html = "") => {
          const d = document.createElement("div");
          d.innerHTML = html;
          out.appendChild(d);
          term.scrollTop = term.scrollHeight;
        };
        term.addEventListener("click", () => getSelection().isCollapsed && input.focus());
        setTimeout(() => input.focus(), 0);

        print(`daivyOS terminal. Type <span class="y">help</span> to get started.`);
        unlock("terminal");

        // "rm -rf /", "rm -fr /*", "rm -rf ~", "rm -rf --no-preserve-root /" ...
        const isNuke = (a) => /-[a-z]*(rf|fr)[a-z]*/i.test(a) && /(^|\s)(\/\*?|~\/?|\*)(\s|$)/.test(a);
        const nuke = () => {
          print(`<span class="y">deleting everything…</span>`);
          setTimeout(crash, 700);
        };

        const apps = Object.keys(APPS).filter((k) => !APPS[k].hidden);
        const cmds = {
          help: () => print(esc(            ["help        this list", "ls [dir]    list files", "cat <file>  print a file", "open <app>  open an app (" + apps.join(", ") + ")",
             "whoami      who am I", "neofetch    system info", "github      go to my GitHub", "date        what time is it", "echo <txt>  repeat after me",
             "snow        let it snow (or not)", "trophies    show achievements",
             "clear       clean up", "exit        close this window"].join("\n"))),
          ls: async (arg) => {
            if (!arg || arg === "~" || arg === ".") return print(`<span class="g">projects/</span>  <span class="g">trash/</span>  about.txt  display.cpl`);
            if (/^projects\/?$/.test(arg)) {
              try { print((await getRepos()).map((r) => `<span class="g">${esc(r.name)}/</span>`).join("  ") || "(empty)"); }
              catch { print("ls: projects: GitHub is not answering"); }
              return;
            }
            if (/^trash\/?$/.test(arg)) return print("old_site.html");
            print(`ls: ${esc(arg)}: No such file or directory`);
          },
          cat: async (arg) => {
            if (!arg) return print("cat: which file?");
            if (arg === "about.txt") {
              try { const u = await getUser(); print(esc(`${u.name || u.login}\n${u.bio || ""}\n${u.html_url}`)); }
              catch { print(`Daivy. github.com/${GH_USER}`); }
              return;
            }
            print(`cat: ${esc(arg)}: No such file or directory`);
          },
          open: (arg) => {
            const id = (arg || "").replace(/\.(txt|exe|cpl)$/, "").replace(/\/$/, "");
            const map = { "about": "about", "projects": "projects", "trash": "trash", "display": "display", "terminal": "terminal", "achievements": "achievements", "trophies": "achievements" };
            if (map[id]) { openApp(map[id]); print(`opening ${esc(id)}…`); }
            else print(`open: don't know how to open '${esc(arg || "")}'`);
          },
          whoami: () => print("guest. but a very welcome one."),
          neofetch: () => print(
`<span class="p">   ▄▄▄▄▄▄   </span>  <span class="p">guest</span>@<span class="p">daivy.dev</span>
<span class="p">  █      █  </span>  ---------------
<span class="p">  █  ▀▀  █  </span>  <span class="y">OS</span>: daivyOS 4.04
<span class="p">  █ ▀▄▄▀ █  </span>  <span class="y">Host</span>: GitHub Pages
<span class="p">  █      █  </span>  <span class="y">Uptime</span>: ${Math.round(performance.now() / 1000)}s
<span class="p">   ▀▀▀▀▀▀   </span>  <span class="y">Shell</span>: dsh 0.1
               <span class="y">Fun</span>: too much`),
          github: () => { window.open(`https://github.com/${GH_USER}`, "_blank", "noopener"); print("opening github…"); },
          date: () => print(new Date().toString()),
          echo: (arg) => print(esc(arg)),
          clear: () => (out.innerHTML = ""),
          exit: () => ctx.close(),
          sudo: (arg) => {
            unlock("sudo");
            if (/^rm\s/.test(arg) && isNuke(arg)) { print("fine. you asked for it."); return nuke(); }
            print("guest is not in the sudoers file. This incident will be reported.");
          },
          rm: (arg) => {
            if (isNuke(arg)) return nuke();
            if (/-[a-z]*r/i.test(arg)) return print(`rm: that's not nearly enough. think bigger.`);
            print("rm: permission denied");
          },
          snow: () => print(snow.toggle() ? "❄ it's snowing." : "snow stopped."),
          trophies: () => {
            print(ACHIEVEMENTS.map((a) => (unlocked.has(a.id) ? `<span class="g">[x]</span> ${esc(a.name)}` : `[ ] ${esc(a.name)}  <span class="y">${esc(a.desc)}</span>`)).join("\n"));
          },
          achievements: () => cmds.trophies(),
          "daivy()": () => print("Close! Wrong console though."),
          daivy: () => cmds["daivy()"](),
          vim: () => print("You are now trapped in vim forever. (Just kidding. Type :q! ... wait, wrong app.)"),
          ":q": () => print("see? you're fine."),
          ":q!": () => print("see? you're fine."),
          ping: () => print("pong"),
          hello: () => print("hi! 👋"),
          cd: (arg) => print(arg ? `cd: no need, everything's right here` : ""),
        };

        input.addEventListener("keydown", async (e) => {
          if (e.key === "ArrowUp") { if (hi > 0) input.value = history[--hi]; e.preventDefault(); return; }
          if (e.key === "ArrowDown") { hi = Math.min(history.length, hi + 1); input.value = history[hi] || ""; e.preventDefault(); return; }
          if (e.key === "l" && e.ctrlKey) { out.innerHTML = ""; e.preventDefault(); return; }
          if (e.key !== "Enter") return;
          const raw = input.value.trim();
          input.value = "";
          print(`<span class="p">daivy@os:~$</span> ${esc(raw)}`);
          if (!raw) return;
          history.push(raw);
          hi = history.length;
          const [name, ...rest] = raw.split(/\s+/);
          const fn = cmds[name.toLowerCase()];
          if (fn) await fn(rest.join(" "));
          else print(`dsh: command not found: ${esc(name)}`);
        });
      },
      onFocus(el) {
        $("input", el)?.focus({ preventScroll: true });
      },
    },

    trash: {
      title: "Recycle Bin",
      label: "Recycle Bin",
      icon: ICONS.trash,
      w: 400,
      h: 260,
      render(body) {
        body.innerHTML = `<div class="folder bevel-in" role="list"></div><div class="statusbar"><div class="bevel-in st">1 object(s)</div></div>`;
        unlock("bin");
        const st = $(".st", body);
        iconGrid($(".folder", body), [
          { label: "old_site.html", icon: ICONS.web, onSelect: () => (st.textContent = "The previous daivy.dev. Rest in peace."), open: () => openApp("oldsite") },
        ]);
      },
    },

    oldsite: {
      title: "old_site.html",
      icon: ICONS.web,
      w: 440,
      h: 300,
      hidden: true,
      render(body) {
        body.innerHTML = `<div class="oldsite bevel-in">
          <img src="./asset/image/icon_sad.png" width="22" height="28" alt="">
          <h1>This site can be reached</h1>
          <p>But <b>daivy.dev</b> is too much fun so we won't show it to you</p>
          <p style="font-size:11px">SITE_TOO_MUCH_FUN</p></div>`;
        unlock("oldsite");
      },
    },

    display: {
      title: "Display Properties",
      label: "display.cpl",
      icon: ICONS.monitor,
      w: 320,
      h: 410,
      render(body) {
        body.innerHTML = `<div class="display">
          <div class="monitor bevel-out"><div class="scr bevel-in"></div></div>
          <div class="swatches"></div>
          <label class="check"><input type="checkbox" class="snow-toggle"> Let it snow</label></div>`;
        const toggle = $(".snow-toggle", body);
        toggle.checked = snow.on;
        toggle.addEventListener("change", () => snow.set(toggle.checked));
        const scr = $(".scr", body);
        const box = $(".swatches", body);
        const paint = (el, wp) => {
          el.style.backgroundColor = wp.color;
          el.style.backgroundImage = wp.img || "none";
          el.style.backgroundSize = wp.size || "auto";
        };
        const draw = () => {
          const cur = localStorage.getItem("wallpaper") || WALLPAPERS[0].id;
          box.innerHTML = "";
          paint(scr, WALLPAPERS.find((w) => w.id === cur) || WALLPAPERS[0]);
          for (const wp of WALLPAPERS) {
            const b = document.createElement("button");
            b.type = "button";
            b.className = "swatch bevel-in" + (wp.id === cur ? " on" : "");
            b.innerHTML = `<span>${esc(wp.name)}</span>`;
            paint(b, wp);
            b.addEventListener("click", () => { setWallpaper(wp.id); unlock("wallpaper"); draw(); });
            box.appendChild(b);
          }
        };
        draw();
      },
    },

    achievements: {
      title: "Achievements",
      label: "Trophies",
      icon: ICONS.trophy,
      w: 380,
      h: 420,
      render(body) {
        body.innerHTML = `<div class="ach-list bevel-in"></div><div class="statusbar"><div class="bevel-in ach-count"></div></div>`;
        const list = $(".ach-list", body);
        const count = $(".ach-count", body);
        const draw = () => {
          list.innerHTML = "";
          for (const a of ACHIEVEMENTS) {
            const row = document.createElement("div");
            row.className = "ach" + (unlocked.has(a.id) ? " on" : "");
            row.innerHTML = `${ICONS.trophy}<div><b></b><small></small></div>`;
            $("b", row).textContent = a.name;
            $("small", row).textContent = a.desc;
            list.appendChild(row);
          }
          count.textContent = `${unlocked.size} of ${ACHIEVEMENTS.length} unlocked`;
        };
        draw();
        achievementViews.add(draw);
        return () => achievementViews.delete(draw);
      },
    },
  };


  // ---------- wallpapers ----------
  const WALLPAPERS = [
    { id: "night", name: "Night", color: "#101422", img: "radial-gradient(rgba(255,255,255,.35) 1px, transparent 1px), radial-gradient(rgba(255,255,255,.15) 1px, transparent 1px)", size: "97px 89px, 41px 37px" },
    { id: "plum", name: "Plum", color: "#3d2350", img: "radial-gradient(rgba(255,255,255,.07) 1px, transparent 1px)", size: "6px 6px" },
    { id: "chrome", name: "Error", color: "#202124" },
    { id: "grid", name: "Grid", color: "#0c2a2a", img: "linear-gradient(rgba(80,255,200,.15) 1px, transparent 1px), linear-gradient(90deg, rgba(80,255,200,.15) 1px, transparent 1px)", size: "24px 24px" },
    { id: "sunset", name: "Sunset", color: "#d14b8f", img: "linear-gradient(180deg, #2a1250 0%, #5b2a9e 40%, #d14b8f 75%, #f6a35b 100%)", size: "auto" },
    { id: "check", name: "Check", color: "#6d6a63", img: "repeating-conic-gradient(#6d6a63 0 25%, #7d7a72 0 50%)", size: "16px 16px" },
  ];
  function setWallpaper(id, save = true) {
    const wp = WALLPAPERS.find((w) => w.id === id) || WALLPAPERS[0];
    const s = document.documentElement.style;
    s.setProperty("--wallpaper", wp.color);
    s.setProperty("--wallpaper-img", wp.img || "none");
    s.setProperty("--wallpaper-size", wp.size || "auto");
    if (save) try { localStorage.setItem("wallpaper", wp.id); } catch {}
  }

  // ---------- desktop, start menu, clock ----------
  const startBtn = $("#start");
  const startMenu = $("#startmenu");

  function buildDesktop() {
    const order = ["about", "projects", "terminal", "achievements", "display", "trash"];
    iconGrid($("#icons"), order.map((id) => ({ label: APPS[id].label, icon: APPS[id].icon, open: () => openApp(id) })));
    desktop.addEventListener("pointerdown", (e) => {
      if (e.target === desktop || e.target.id === "icons") {
        document.querySelectorAll("#icons .icon.selected").forEach((x) => x.classList.remove("selected"));
      }
    });

    const items = $(".sm-items", startMenu);
    const entry = (icon, label, fn) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "sm-item";
      b.setAttribute("role", "menuitem");
      b.innerHTML = `${icon}<span></span>`;
      $("span", b).textContent = label;
      b.addEventListener("click", () => { closeStart(); fn(); });
      items.appendChild(b);
    };
    entry(ICONS.folder, "Projects", () => openApp("projects"));
    entry(ICONS.note, "About me", () => openApp("about"));
    entry(ICONS.terminal, "Terminal", () => openApp("terminal"));
    entry(ICONS.trophy, "Achievements", () => openApp("achievements"));
    entry(ICONS.monitor, "Display", () => openApp("display"));
    entry(ICONS.github, "GitHub", () => window.open(`https://github.com/${GH_USER}`, "_blank", "noopener"));
    items.insertAdjacentHTML("beforeend", '<div class="sm-sep"></div>');
    entry(ICONS.power, "Shut Down…", shutDown);

    startBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      startMenu.hidden ? openStart() : closeStart();
    });
    document.addEventListener("pointerdown", (e) => {
      if (!startMenu.hidden && !startMenu.contains(e.target) && !startBtn.contains(e.target)) closeStart();
    });
    document.addEventListener("keydown", (e) => e.key === "Escape" && closeStart());

    const clock = $("#clock");
    const tick = () => (clock.textContent = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }));
    tick();
    setInterval(tick, 10000);
  }
  function openStart() {
    startMenu.hidden = false;
    startMenu.style.zIndex = ++zTop + 1000;
    startBtn.classList.add("pressed");
    startBtn.setAttribute("aria-expanded", "true");
    $(".sm-item", startMenu)?.focus();
  }
  function closeStart() {
    startMenu.hidden = true;
    startBtn.classList.remove("pressed");
    startBtn.setAttribute("aria-expanded", "false");
  }

  // ---------- boot sequence ----------
  const boot = $("#boot");
  const shutdown = $("#shutdown");

  function showDesktop() {
    boot.hidden = shutdown.hidden = true;
    desktop.hidden = false;
    $("#taskbar").hidden = false;
    sessionStorage.setItem("booted", "1");
    if (!wins.size) openApp("about");
    setTimeout(() => unlock("boot"), 800);
  }

  let booting = false;
  async function runBoot() {
    if (booting) return;
    booting = true;
    shutdown.hidden = true;
    boot.hidden = false;
    boot.textContent = "";
    let skip = false;
    const skipper = () => (skip = true);
    boot.addEventListener("click", skipper);
    document.addEventListener("keydown", skipper);

    const lines = [
      ["daivyBIOS v4.04  (c) 2026 daivy.dev", 300],
      ["", 100],
      ["Memory test: <span class='ok'>65536K OK</span>", 500],
      ["Detecting primary master ... GitHub Pages", 250],
      ["Detecting fun ............. <span class='warn'>TOO MUCH</span>", 450],
      ["Loading SITE_TOO_MUCH_FUN.SYS ... <span class='warn'>ignored</span>", 400],
      ["Removing tailwind-cdn.js ....... <span class='ok'>done</span>", 350],
      ["", 100],
      ["Starting daivyOS<span class='cursor'>_</span>", 700],
    ];
    for (const [html, wait] of lines) {
      if (skip) break;
      boot.insertAdjacentHTML("beforeend", html + "\n");
      await sleep(wait);
    }
    boot.removeEventListener("click", skipper);
    document.removeEventListener("keydown", skipper);
    booting = false;
    showDesktop();
  }

  function shutDown() {
    for (const key of [...wins.keys()]) closeWin(key);
    desktop.hidden = true;
    $("#taskbar").hidden = true;
    shutdown.hidden = false;
    sessionStorage.removeItem("booted");
    unlock("shutdown");
  }

  // ---------- crash (rm -rf /) ----------
  let crashing = false;
  async function crash() {
    if (crashing) return;
    crashing = true;
    closeStart();
    const screen = $("#crash");
    const pct = $("#crash-pct");
    pct.textContent = "0";
    screen.hidden = false;
    unlock("crash");
    await sleep(1200);
    for (let p = 0; p < 100; ) {
      p = Math.min(100, p + 1 + Math.floor(Math.random() * 9));
      pct.textContent = p;
      await sleep(80 + Math.random() * 160);
    }
    await sleep(700);
    for (const key of [...wins.keys()]) closeWin(key);
    desktop.hidden = true;
    $("#taskbar").hidden = true;
    screen.hidden = true;
    crashing = false;
    runBoot();
  }

  // ---------- achievements ----------
  const ACHIEVEMENTS = [
    { id: "boot", name: "Hello, World", desc: "Boot daivyOS." },
    { id: "terminal", name: "I'm In", desc: "Open the Terminal." },
    { id: "sudo", name: "Nice Try", desc: "Ask for root. Get reported." },
    { id: "bin", name: "Dumpster Diver", desc: "Look inside the Recycle Bin." },
    { id: "oldsite", name: "Archaeologist", desc: "Dig up the old site." },
    { id: "wallpaper", name: "Interior Decorator", desc: "Change the wallpaper." },
    { id: "juggler", name: "Juggler", desc: "Have 5 windows open at once." },
    { id: "snowedin", name: "Snowed In", desc: "Let snow pile up on a window." },
    { id: "shake", name: "Shake It Off", desc: "Shake the snow off a window." },
    { id: "crash", name: "Kernel Panic", desc: "Delete everything. Everything." },
    { id: "shutdown", name: "Safe to Turn Off", desc: "Shut daivyOS down." },
    { id: "devtools", name: "Source Diver", desc: "Find the secret in the dev tools console." },
    { id: "all", name: "Completionist", desc: "Unlock every other achievement." },
  ];
  const unlocked = new Set();
  try { JSON.parse(localStorage.getItem("achievements") || "[]").forEach((id) => unlocked.add(id)); } catch {}
  const achievementViews = new Set();

  const toasts = document.createElement("div");
  toasts.id = "toasts";
  toasts.setAttribute("aria-live", "polite");
  document.body.appendChild(toasts);

  function unlock(id) {
    const a = ACHIEVEMENTS.find((x) => x.id === id);
    if (!a || unlocked.has(id)) return;
    unlocked.add(id);
    try { localStorage.setItem("achievements", JSON.stringify([...unlocked])); } catch {}
    achievementViews.forEach((draw) => draw());

    const t = document.createElement("div");
    t.className = "toast bevel-out";
    t.innerHTML = `${ICONS.trophy}<div><b>Achievement unlocked</b><span></span><small></small></div>`;
    $("span", t).textContent = a.name;
    $("small", t).textContent = a.desc;
    toasts.appendChild(t);
    requestAnimationFrame(() => requestAnimationFrame(() => t.classList.add("in")));
    setTimeout(() => {
      t.classList.remove("in");
      setTimeout(() => t.remove(), 400);
    }, 4500);

    if (ACHIEVEMENTS.every((x) => x.id === "all" || unlocked.has(x.id))) setTimeout(() => unlock("all"), 600);
  }

  // ---------- snow ----------
  const snow = (() => {
    const cv = document.createElement("canvas");
    cv.id = "snow";
    cv.setAttribute("aria-hidden", "true");
    document.body.appendChild(cv);
    const ctx = cv.getContext("2d");
    const BIN = 4;      // px per pile column
    const MAX = 9;      // max pile height in px
    const taskbar = $("#taskbar");
    let W = 0, H = 0, flakes = [], piles = new Map(), raf = 0, running = false;

    function resize() {
      const dpr = Math.min(2, devicePixelRatio || 1);
      W = innerWidth; H = innerHeight;
      cv.width = W * dpr; cv.height = H * dpr;
      cv.style.width = W + "px"; cv.style.height = H + "px";
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const want = Math.min(220, Math.round((W * H) / 8000));
      while (flakes.length < want) flakes.push(flake(false));
      flakes.length = want;
    }
    const flake = (fromTop) => ({
      x: Math.random() * W,
      y: fromTop ? -4 - Math.random() * 40 : Math.random() * H,
      s: Math.random() < 0.3 ? 3 : 2,
      vy: 0.35 + Math.random() * 0.7,
      ph: Math.random() * Math.PI * 2,
    });

    // Surfaces snow can land on, topmost first.
    function surfaces() {
      const list = [];
      for (const [key, rec] of wins) {
        if (rec.el.hidden) continue;
        list.push({ key, r: rec.el.getBoundingClientRect(), z: +rec.el.style.zIndex || 0 });
      }
      list.sort((a, b) => b.z - a.z);
      if (!taskbar.hidden) list.push({ key: "taskbar", r: taskbar.getBoundingClientRect(), z: -1 });
      return list;
    }
    // Is point (x, y) hidden behind a surface above index i?
    const covered = (list, i, x, y) => {
      for (let j = 0; j < i; j++) {
        const r = list[j].r;
        if (x >= r.left && x < r.right && y >= r.top && y < r.bottom) return true;
      }
      return false;
    };

    function syncPiles(list) {
      const seen = new Set();
      for (const s of list) {
        seen.add(s.key);
        const p = piles.get(s.key);
        const r = s.r;
        if (p && (p.left !== r.left || p.top !== r.top || p.width !== r.width)) {
          // the window moved: shake the snow off
          if (p.total > 25 && s.key !== "taskbar") unlock("shake");
          p.bins.forEach((h, i) => {
            for (let k = 0; k < h / 3; k++) {
              const f = flake(false);
              f.x = p.left + i * BIN + Math.random() * BIN;
              f.y = p.top - Math.random() * h;
              f.vy = 1 + Math.random() * 1.5;
              flakes.push(f);
            }
          });
          piles.delete(s.key);
        }
        if (!piles.has(s.key)) {
          piles.set(s.key, { left: r.left, top: r.top, width: r.width, bins: new Float32Array(Math.ceil(r.width / BIN)), total: 0 });
        }
      }
      for (const key of [...piles.keys()]) if (!seen.has(key)) piles.delete(key);
    }

    function step(t) {
      raf = requestAnimationFrame(step);
      ctx.clearRect(0, 0, W, H);
      if (desktop.hidden) return;

      const list = surfaces();
      syncPiles(list);
      const want = Math.min(220, Math.round((W * H) / 8000));

      for (let i = flakes.length - 1; i >= 0; i--) {
        const f = flakes[i];
        const py = f.y;
        f.y += f.vy;
        f.x += Math.sin(t / 1400 + f.ph) * 0.35;
        let landed = false;
        for (let k = 0; k < list.length && !landed; k++) {
          const { key, r } = list[k];
          if (f.x < r.left || f.x >= r.right) continue;
          const p = piles.get(key);
          const b = Math.floor((f.x - r.left) / BIN);
          const surface = r.top - p.bins[b];
          if (py <= surface && f.y >= surface && p.bins[b] < MAX && !covered(list, k, f.x, r.top + 1)) {
            p.bins[b] = Math.min(MAX, p.bins[b] + f.s * 1.2);
            if (b > 0) p.bins[b - 1] = Math.min(MAX, p.bins[b - 1] + f.s * 0.5);
            if (b < p.bins.length - 1) p.bins[b + 1] = Math.min(MAX, p.bins[b + 1] + f.s * 0.5);
            p.total++;
            if (p.total >= 50 && key !== "taskbar") unlock("snowedin");
            landed = true;
          }
        }
        if (landed || f.y > H) {
          if (flakes.length > want) flakes.splice(i, 1);
          else Object.assign(f, flake(true));
        }
      }

      ctx.fillStyle = "rgba(255,255,255,0.9)";
      for (const f of flakes) ctx.fillRect(Math.round(f.x), Math.round(f.y), f.s, f.s);

      list.forEach((s, k) => {
        const p = piles.get(s.key);
        if (!p.total) return;
        ctx.fillStyle = "#fff";
        p.bins.forEach((h, i) => {
          if (h < 0.5) return;
          const x = p.left + i * BIN;
          if (covered(list, k, x + BIN / 2, p.top + 1)) return;
          const hh = Math.round(h);
          ctx.fillRect(x, p.top - hh, Math.min(BIN, p.left + p.width - x), hh);
        });
      });
    }

    const api = {
      on: false,
      set(v) {
        api.on = v;
        try { localStorage.setItem("snow", v ? "on" : "off"); } catch {}
        if (v && !running) {
          running = true;
          cv.hidden = false;
          resize();
          raf = requestAnimationFrame(step);
        } else if (!v && running) {
          running = false;
          cancelAnimationFrame(raf);
          piles.clear();
          ctx.clearRect(0, 0, W, H);
          cv.hidden = true;
        }
        return v;
      },
      toggle: () => api.set(!api.on),
    };
    addEventListener("resize", () => running && resize());

    // On by default in December, unless the visitor prefers less motion.
    const pref = localStorage.getItem("snow");
    const december = new Date().getMonth() === 11;
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (pref ? pref === "on" : december && !calm) {
      api.set(true);
      if (!pref) try { localStorage.removeItem("snow"); } catch {}
    }
    return api;
  })();

  // ---------- go ----------
  setWallpaper(localStorage.getItem("wallpaper") || WALLPAPERS[0].id, false);
  buildDesktop();
  shutdown.addEventListener("click", runBoot);

  if (sessionStorage.getItem("booted") || new URLSearchParams(location.search).has("desktop")) showDesktop();
  else runBoot();

  window.daivy = () => {
    unlock("devtools");
    return "🏆 You found it. Now go check the Achievements app.";
  };
  console.log(
    "%cdaivyOS%c\nYou opened the dev tools. Respect.\nPsst: type daivy() and press Enter.",
    "font: 28px monospace; color: #4aa3f0",
    "font: 12px monospace; color: inherit"
  );
})();
