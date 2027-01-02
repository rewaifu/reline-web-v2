//#region \0reline-host:reze-js/internal/reactivity
var e = globalThis.__RELINE__?.["reze-js/internal/reactivity"];
if (e === void 0) throw Error("Reline host not found: this plugin must be loaded by Reline");
e.action, e.beginContinuation;
var t = e.computed;
e.resource;
var n = e.signal;
e.withResourceSite;
//#endregion
//#region \0reline-host:reze-js/internal/runtime
var r = globalThis.__RELINE__?.["reze-js/internal/runtime"];
if (r === void 0) throw Error("Reline host not found: this plugin must be loaded by Reline");
r.ContextNotFoundError, r.action, r.addEventListener;
var i = r.append;
r.asyncComponent, r.asyncComputed, r.asyncViews, r.boundary;
var a = r.branch;
r.catchError, r.child, r.choose, r.className, r.computed;
var o = r.createComponent;
r.createContext, r.createSignalFrame, r.createUniqueId;
var s = r.delegateEvents;
r.dynamic, r.dynamicElement;
var c = r.effect;
r.effectScope, r.element, r.elementMathML, r.elementSVG, r.fixedRenderEffect, r.flush, r.getOwner, r.head, r.hotComponent;
var l = r.insert;
r.isInBoundary, r.island;
var u = r.list, d = r.mergeProps;
r.next, r.omitProps;
var f = r.onCleanup;
r.portal, r.profileComponent, r.profileCreated, r.profileDisposed, r.profileHook, r.profileReran, r.profileWrote, r.provideContext, r.readonly, r.reconcileArrays, r.render;
var p = r.renderEffect;
r.repeat, r.root, r.runWithOwner, r.runWithSignalFrame, r.selector;
var m = r.setAttribute;
r.setAttributeNS, r.setBoolAttribute, r.setProfileHook, r.signal, r.splitProps;
var h = r.spread;
r.startProfileSession, r.stopProfileSession;
var g = r.store;
r.style, r.submitProfileSession;
var _ = r.template;
r.templateMathML, r.templateSVG, r.templateWithTextNodes, r.toggleClass, r.trigger;
var v = r.untrack, y = r.use;
r.useContext, r.withReloadScope;
//#endregion
//#region sdk/index.ts
var b = (e) => e, x = (e, t = "[data-flip-key]") => {
	if (e) {
		for (let n of Array.from(e.querySelectorAll(t))) if (typeof n.getAnimations == "function") for (let e of n.getAnimations()) "transitionProperty" in e || e.cancel();
	}
}, S = (e, t, n, r = (e) => e.dataset.nodeId ?? null) => {
	if (!e) {
		n();
		return;
	}
	x(e, t);
	let i = (t) => t.getBoundingClientRect().top - e.getBoundingClientRect().top, a = /* @__PURE__ */ new Map();
	for (let n of Array.from(e.querySelectorAll(t))) {
		let e = r(n);
		e !== null && a.set(e, i(n));
	}
	n(), requestAnimationFrame(() => {
		for (let n of Array.from(e.querySelectorAll(t))) {
			let e = r(n), t = e === null ? void 0 : a.get(e);
			if (t === void 0) continue;
			let o = t - i(n);
			Math.abs(o) < 1 || n.animate([{ transform: `translateY(${o}px)` }, { transform: "none" }], {
				duration: 350,
				easing: "cubic-bezier(0.22, 1, 0.36, 1)"
			});
		}
	});
}, C = 6, w = 48, T = .5, E = (e, t) => {
	if (!(e instanceof Element)) return !1;
	for (let n = e; n !== null && n !== t; n = n.parentElement) if (n.matches("input, button, a, select, textarea, label, [role='switch'], [role='button']") || n.querySelector("input, button, a, select, textarea, [role='switch']") !== null) return !0;
	return !1;
}, D = (e, t) => {
	let [r, i] = n(null), [a, o] = n(null), s = null, c = 0, l = 0, u = () => {
		let t = e();
		return t === void 0 ? [] : Array.from(t.querySelectorAll("[data-flip-key]"));
	}, d = (t) => {
		let n = u(), { top: r, bottom: i } = e().getBoundingClientRect(), a = Math.min(i, Math.max(r, t));
		for (let e = 0; e < n.length; e++) {
			let t = n[e].getBoundingClientRect();
			if (a < t.top + t.height / 2) return e;
		}
		return n.length;
	}, f = () => {
		cancelAnimationFrame(l), s = null, i(null), o(null);
	}, p = () => {
		if (s === null) return null;
		let e = u().indexOf(s.el);
		return e === -1 ? s.index : e;
	}, m = (e) => {
		c = e;
		let t = p();
		if (t === null) return;
		let n = d(e);
		o(() => n === t || n === t + 1 ? null : n);
	}, h = (t, n = t) => {
		let r = e();
		if (r === void 0 || !s?.el.hasPointerCapture(s.id)) {
			f();
			return;
		}
		let { top: i, bottom: a } = r.getBoundingClientRect(), o = Math.min(t - n, 50) * T;
		c < Math.min(i + w, s.y) && (r.scrollTop -= o), c > Math.max(a - w, s.y) && (r.scrollTop += o), m(c), l = requestAnimationFrame((e) => h(e, t));
	}, g = (e) => {
		let n = p(), r = n === null ? null : d(e);
		if (f(), n === null || r === null) return;
		let i = r > n ? r - 1 : r;
		i !== n && (t(n, i), queueMicrotask(() => u()[i]?.scrollIntoView?.({ block: "nearest" })));
	}, _ = (e, n) => {
		n < 0 || n >= u().length || t(e, n);
	};
	return {
		dragIndex: () => r(),
		dropIndex: () => a(),
		handlers: (t) => ({
			onPointerDown: (e) => {
				(e.pointerType !== "mouse" || e.button === 0) && (f(), !E(e.target, e.currentTarget) && (s = {
					index: t,
					el: e.currentTarget,
					id: e.pointerId,
					x: e.clientX,
					y: e.clientY
				}, e.currentTarget.setPointerCapture(e.pointerId)));
			},
			onPointerMove: (t) => {
				if (s !== null && s.id === t.pointerId) {
					if (r() === null) {
						if (Math.hypot(t.clientX - s.x, t.clientY - s.y) < C) return;
						x(e()), i(() => p() ?? s.index), l = requestAnimationFrame(h);
					}
					m(t.clientY);
				}
			},
			onPointerUp: (e) => {
				s !== null && s.id === e.pointerId && (r() === null ? f() : g(e.clientY));
			},
			onPointerCancel: (e) => {
				s !== null && s.id === e.pointerId && f();
			},
			onKeyDown: (e) => {
				if (r() !== null || e.target !== e.currentTarget || e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
				e.preventDefault();
				let n = e.currentTarget, i = u().indexOf(n), a = i === -1 ? t : i;
				_(a, e.key === "ArrowUp" ? a - 1 : a + 1), queueMicrotask(() => n?.focus());
			}
		})
	};
}, O = /* @__PURE__ */ new Map([
	["folder_reader", "path"],
	["unarchive", "path"],
	["psd_postprocess", "source_path"]
]), k = (e) => e.replace(/^(\.\/+)+|\/+$/g, ""), A = (e, t) => t.type === e && !t.meta?.disabled && typeof t.options.path == "string" ? k(t.options.path) : void 0, j = (e) => {
	let t = !1;
	return e.map((e) => {
		t ||= A("folder_reader", e) !== void 0;
		let n = t ? A("folder_writer", e) : void 0;
		return n !== void 0 && (t = !1), n;
	});
}, M = (e, t) => {
	let n = k(e), r = [...t].sort(([e], [t]) => t.length - e.length).find(([e]) => `${n}/`.startsWith(`${e}/`));
	if (r === void 0) return e;
	let [i, a] = r;
	return a + n.slice(i.length);
}, ee = (e, t) => {
	let n = new Map(t), r = j(e.nodes), i = (t) => {
		let i = r[e.nodes.indexOf(t)];
		i !== void 0 && n.set(i, i);
		let a = O.get(t.type) ?? "", o = t.options[a];
		if (typeof o != "string") return t;
		let s = {
			...t.options,
			[a]: M(o, n)
		};
		return {
			...t,
			options: s
		};
	};
	return {
		preprocess: e.preprocess.map(i),
		nodes: e.nodes.map(i),
		postprocess: e.postprocess?.map(i)
	};
}, te = (e, { ok: t, warnings: n = [] }) => {
	let r = j(e.nodes), i = /* @__PURE__ */ new Map();
	for (let t of e.preprocess) {
		let e = A("cleandir", t);
		e !== void 0 && i.set(e, e);
	}
	for (let { code: e, at: t, params: a } of n) {
		let n = r[t.index ?? -1];
		e === "output_exists" && n !== void 0 && typeof a.result == "string" && i.set(n, a.result);
	}
	let a = /* @__PURE__ */ new Map();
	for (let e of r) {
		if (e === void 0) continue;
		let n = M(e, i);
		(t || n !== e) && a.set(e, n);
	}
	return a;
}, ne = "\n.rq { display: flex; flex-direction: column; gap: var(--space-3); min-width: 0; }\n.rq-actions { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-2); }\n.rq-opened { display: inline-flex; align-items: center; gap: var(--space-2); min-width: 0; height: 32px; box-sizing: border-box; padding-left: var(--space-2); font-size: var(--font-size-sm); background: color-mix(in srgb, var(--color-primary) 22%, transparent); border: 1px solid var(--color-primary); border-radius: var(--radius-sm); }\n.rq-opened > svg { flex: none; }\n.rq-opened > span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }\n.rq-opened .rq-close { width: 30px; height: 100%; background: none; border: 0; }\n@media (pointer: coarse) { .rq-opened { height: var(--touch-min); } .rq-opened .rq-close { width: var(--touch-min); } }\n.rq-list { display: flex; flex-direction: column; gap: var(--space-2); margin: 0; padding: 0; list-style: none; }\n.rq-step { position: relative; display: flex; flex-wrap: wrap; align-items: center; background: var(--color-surface-strong); border: 1px solid var(--color-border); border-radius: var(--radius-md); cursor: pointer; -webkit-user-select: none; user-select: none; transition: margin var(--transition-fast), transform var(--transition-fast), opacity var(--transition-fast); }\n.rq-step:hover { border-color: var(--color-primary); }\n.rq-step[data-status=\"ok\"] { border-color: color-mix(in srgb, var(--color-success) 55%, var(--color-border)); }\n.rq-step[data-status=\"failed\"] { border-color: var(--color-danger); }\n.rq-step[data-status=\"running\"] { border-color: var(--color-primary); }\n.rq-step[aria-current] { border-color: var(--color-primary); background: color-mix(in srgb, var(--color-primary) 22%, var(--color-surface-strong)); }\n.rq-step[data-off] > .rq-text { opacity: .55; }\n.rq-step[data-dragging] { opacity: .35; transform: scale(.97); }\n/* the slot the step will drop into, as between the node cards */\n.rq-step[data-drop]::before { content: \"\"; position: absolute; left: var(--space-2); right: var(--space-2); height: 12px; box-sizing: border-box; background: color-mix(in srgb, var(--color-primary) 15%, transparent); border: 1px dashed var(--color-primary); border-radius: var(--radius-sm); }\n.rq-step[data-drop=\"before\"] { margin-top: calc(12px + var(--space-2)); }\n.rq-step[data-drop=\"before\"]::before { bottom: calc(100% + var(--space-2) + 1px); }\n.rq-step[data-drop=\"after\"] { margin-bottom: calc(12px + var(--space-2)); }\n.rq-step[data-drop=\"after\"]::before { top: calc(100% + var(--space-2) + 1px); }\n.rq-grip { display: inline-flex; flex: none; align-self: stretch; align-items: center; justify-content: center; width: 36px; color: var(--color-text-muted); cursor: grab; touch-action: none; }\n.rq-grip:hover { color: var(--color-text); }\n.rq-grip:active { cursor: grabbing; }\n@media (pointer: coarse) { .rq-grip { width: 44px; } }\n.rq-text { display: flex; flex: 1; flex-wrap: wrap; align-items: center; gap: 0 var(--space-3); min-width: 0; padding: var(--space-1) var(--space-3) var(--space-1) var(--space-2); }\n.rq-name { position: relative; display: flex; flex: 1 1 auto; align-items: center; min-width: 0; max-width: 100%; min-height: 32px; }\n.rq-name > span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }\n.rq-name > span[aria-hidden] { visibility: hidden; }\n.rq-name > input { position: absolute; inset: 0; height: 100%; }\n@media (pointer: coarse) { .rq-name { min-height: var(--touch-min); } }\n.rq-meta { margin: 0; color: var(--color-text-muted); font-size: var(--font-size-sm); }\n.rq-note, .rq-name input { -webkit-user-select: text; user-select: text; }\n.rq-bad { color: var(--color-danger); }\n/* a line of its own, so the name and the controls stay level with each other */\n.rq-note { flex: 1 0 100%; box-sizing: border-box; margin: 0; padding: var(--space-1) var(--space-3); border-top: 1px solid var(--color-border); color: var(--color-danger); font-size: var(--font-size-sm); overflow-wrap: anywhere; }\n.rq-err, .rq-muted, .rq-line { margin: 0; font-size: var(--font-size-sm); overflow-wrap: anywhere; }\n.rq-err { color: var(--color-danger); }\n.rq-muted { color: var(--color-text-muted); }\n.rq-run { display: flex; flex-direction: column; gap: var(--space-2); min-width: 0; }\n/* between the editor's own buttons and the state of the link */\n.rq-apart { padding: var(--space-2) 0; border: solid var(--color-border); border-width: 1px 0 0 0; }\n.rq-actions > button { font-size: inherit; font-weight: 600; }\n.rq-run .rq-actions > button { border-color: var(--color-primary); }\n.rq-code > svg { width: 16px; height: 16px; }\n/* the strip at the end of a row, as the × of a preset */\n.rq-side.rq-side { align-self: stretch; width: 28px; height: auto; color: var(--color-text-muted); background: none; border: 0; border-left: 1px solid var(--color-border); border-radius: 0; }\n.rq-side.rq-side:hover:not(:disabled) { color: var(--color-text); border-color: var(--color-border); background: color-mix(in srgb, var(--color-primary) 18%, transparent); }\n@media (pointer: coarse) { .rq-side.rq-side { width: var(--touch-min); } }\n.rq-play.rq-side { width: 32px; }\n.rq-play > svg { width: 14px; height: 14px; }\n@media (pointer: coarse) { .rq-play.rq-side { width: var(--touch-min); } }\n.rq-remove.rq-side { border-radius: 0 calc(var(--radius-md) - 1px) calc(var(--radius-md) - 1px) 0; }\n.rq-step:has(> .rq-note) > .rq-remove.rq-side { border-bottom-right-radius: 0; }\n.rq-remove > svg { width: 13px; height: 13px; }\n.rq-preset.rq-side { width: 44px; margin-right: calc(-1 * var(--space-1)); }\n.rq-preset > svg { width: 20px; height: 20px; }\n.rq-toast { position: fixed; z-index: var(--z-popover); width: max-content; max-width: min(320px, calc(100vw - 2 * var(--space-2))); box-sizing: border-box; padding: var(--space-2) var(--space-3); color: var(--color-text); font-size: var(--font-size-sm); overflow-wrap: anywhere; background: var(--color-surface-raised); border: 1px solid var(--color-success); border-radius: var(--radius-sm); box-shadow: var(--shadow-popover); pointer-events: none; }\n.rq-toast[data-bad] { border-color: var(--color-danger); }\n.rq-toast:empty { visibility: hidden; }\n", re = {
	en: {
		tab: "Queue",
		empty: "The queue is empty. Add your stack, a preset, or config files.",
		importFiles: "Import configs…",
		clear: "Clear queue",
		stopOnError: "Stop at the first failure",
		run: "▶ Run queue",
		resume: "⟳ Resume queue",
		runOne: "Run this step alone",
		reset: "Reset queue",
		resetHint: "Make every step waiting again",
		waits: "The queue waits for the run to end",
		add: "Add to queue",
		addNamed: "Add {name} to the queue",
		addCode: "Add this config to the queue",
		added: "Added to the queue: {name}",
		skip: "Skip",
		nodes: "{count} nodes",
		errors: "{count} errors",
		enable: "Include {name} in the queue",
		open: "Open {name} in the editor",
		aside: "Your own stack is set aside",
		back: "Back to your stack",
		name: "Step name",
		grip: "Move the step: drag it, or press ↑/↓",
		remove: "Remove step",
		"status.pending": "waiting",
		"status.running": "running",
		"status.ok": "done",
		"status.failed": "failed",
		"status.cancelled": "stopped",
		"status.skipped": "skipped",
		invalid: "The config is invalid: {detail}",
		badFile: "{file}: {detail}",
		notOpened: "The editor did not take the config",
		full: "The queue is not saved: the plugin is out of storage",
		noRoom: "The plugin is out of storage: remove the steps you do not need",
		dropAsk: "The stack in the editor is not kept anywhere and will be lost. Continue?",
		oldEditor: "The queue needs a newer version of the editor",
		stepName: "Step {n}",
		badge: "Queue {at}/{total}",
		done: "Queue finished: {ok} of {total} steps done",
		nothing: "Nothing to run: no step is switched on"
	},
	ru: {
		tab: "Очередь",
		empty: "В очереди пусто. Добавьте свой стек, пресет или файлы конфигов.",
		importFiles: "Импорт конфигов…",
		clear: "Очистить очередь",
		stopOnError: "Остановиться на первой ошибке",
		run: "▶ Запустить очередь",
		resume: "⟳ Продолжить очередь",
		runOne: "Запустить только этот шаг",
		reset: "Сброс очереди",
		resetHint: "Вернуть все шаги в «ждёт»",
		waits: "Очередь ждёт конца запуска",
		add: "Добавить в очередь",
		addNamed: "Добавить {name} в очередь",
		addCode: "Добавить этот конфиг в очередь",
		added: "Добавлено в очередь: {name}",
		skip: "Пропустить",
		nodes: "нод: {count}",
		errors: "ошибок: {count}",
		enable: "Включить {name} в очередь",
		open: "Открыть {name} в редакторе",
		aside: "Ваш стек отложен",
		back: "Вернуться к своему стеку",
		name: "Название шага",
		grip: "Переместить шаг: перетащите или нажмите ↑/↓",
		remove: "Убрать шаг",
		"status.pending": "ждёт",
		"status.running": "идёт",
		"status.ok": "готово",
		"status.failed": "ошибка",
		"status.cancelled": "остановлен",
		"status.skipped": "пропущен",
		invalid: "Конфиг некорректен: {detail}",
		badFile: "{file}: {detail}",
		notOpened: "Редактор не принял конфиг",
		full: "Очередь не сохранена: у плагина закончилось место",
		noRoom: "У плагина закончилось место: уберите лишние шаги",
		dropAsk: "Стек, который сейчас в редакторе, нигде не сохранён и пропадёт. Продолжить?",
		oldEditor: "Очереди нужна более новая версия редактора",
		stepName: "Шаг {n}",
		badge: "Очередь {at}/{total}",
		done: "Очередь завершена: готово шагов — {ok} из {total}",
		nothing: "Запускать нечего: ни один шаг не включён"
	}
}, ie = "<p class=rq-line role=status>", N = "state", ae = 300, oe = 2e3, P = 6, se = "[data-flip-key]", ce = ".rq, .rq-actions, .rq-run", F = (e) => JSON.parse(JSON.stringify(e)), I = (e) => e instanceof Error ? e.message : String(e), le = (e) => {
	if (e === void 0) return;
	if (e.stage === "download") return `${Math.round(e.percent)}%`;
	let { done: t = 0, total: n = 0 } = e;
	return n > 0 ? `${Math.round(t)}/${Math.round(n)}` : void 0;
}, L = ({ status: e }) => e === "ok" || e === "skipped", ue = (e) => JSON.stringify(e, (e, t) => typeof t == "object" && t && !Array.isArray(t) ? Object.fromEntries(Object.entries(t).sort(([e], [t]) => e < t ? -1 : 1)) : t), de = b({ activate(e) {
	let r = (t, n) => e.i18n.t(t, n), s = (t, n) => e.i18n.text(t, n), b = (t) => e.i18n.render(t);
	if (e.i18n.add("en", re.en), e.i18n.add("ru", re.ru), typeof e.i18n.render != "function") throw Error(r("oldEditor"));
	e.ui.styles(ne);
	let { Button: x, IconButton: C, Input: w, Icon: T, Switch: E } = e.ui.kit, O = () => v(() => F(e.config.toPure(e.store.nodes()))), k = () => v(() => ue(e.store.nodes().map(({ type: e, name: t, enabled: n, options: r, ext: i }) => ({
		type: e,
		name: t,
		enabled: n,
		options: r,
		ext: i
	})))), A = g((() => {
		let t = e.storage.getJson(N), n = Array.isArray(t?.steps) ? t.steps : [], r = t?.seen === k();
		return {
			steps: n.map((e) => ({
				...e,
				status: e.status === "running" ? "pending" : e.status
			})),
			stopOnError: t?.stopOnError ?? !0,
			open: r ? t?.open : void 0,
			own: t?.own,
			seen: r ? t?.seen : void 0,
			runs: t?.runs,
			results: t?.results
		};
	})()), j = e.storage.set(N, JSON.stringify(A)), [M, de] = n(!j), [fe, R] = n(void 0), [z, pe] = n(!1), [me, he] = n(!1), [B, V] = n([]), [ge, H] = n(void 0), [_e, ve] = n(!1), U = (t) => v(() => {
		t(A);
		let n = e.storage.set(N, JSON.stringify(A));
		return de(!n), n;
	}), ye = (e, t) => {
		if (!U(e) && j) throw U(t), Error(r("noRoom"));
	}, W = (e, t) => U((n) => {
		let r = n.steps.find((t) => t.id === e);
		r !== void 0 && Object.assign(r, t);
	}), be = () => "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`, xe = () => {
		let e = new Set(A.steps.map(({ name: e }) => e)), t = A.steps.length + 1;
		for (; e.has(r("stepName", { n: t }));) t += 1;
		return r("stepName", { n: t });
	}, Se = (e, t) => {
		let n = be();
		ye((r) => {
			r.steps.push({
				id: n,
				name: e,
				enabled: !0,
				config: t,
				status: "pending"
			});
		}, (e) => {
			e.steps = e.steps.filter((e) => e.id !== n);
		});
	}, Ce = async (t) => {
		R(() => void 0);
		for (let n of Array.from(t)) try {
			let t = e.config.parse(await n.text());
			Se(n.name.replace(/\.json$/i, ""), F(e.config.toPure(t)));
		} catch (e) {
			R(() => s("badFile", {
				file: n.name,
				detail: I(e)
			}));
		}
	}, G = !1, K, q = () => {
		if (K === void 0) return;
		window.clearTimeout(K), K = void 0;
		let e = O();
		U((t) => {
			let n = t.steps.find(({ id: e }) => e === t.open);
			n !== void 0 && (n.config = e, t.seen = k());
		});
	};
	e.store.observe(({ origin: e }) => {
		if (!(G || v(() => A.open) === void 0)) {
			if (window.clearTimeout(K), e === "disk") {
				K = void 0, U((e) => {
					e.open = void 0, e.seen = void 0;
				});
				return;
			}
			K = window.setTimeout(q, ae);
		}
	}), window.addEventListener("pagehide", q);
	let we = (t) => {
		G = !0;
		try {
			let n = e.store.nodes()[0]?.uid;
			if (t.length === 0) for (let t of e.store.nodes().map((e) => e.uid)) e.store.dispatch({
				type: "DELETE",
				payload: t
			});
			else e.config.replaceStack(t);
			if (t.length > 0 && e.store.nodes()[0]?.uid === n) throw Error(r("notOpened"));
		} finally {
			G = !1;
		}
	}, Te = () => A.own === void 0 || A.open !== void 0 || window.confirm(r("dropAsk")), Ee = (t) => v(() => {
		if (A.open === t) return;
		q();
		let n = A.steps.find((e) => e.id === t);
		if (n === void 0 || !Te()) return;
		R(() => void 0);
		let r = (e) => {
			e.own = void 0;
		}, i = A.own === void 0, a = F(e.store.nodes());
		try {
			i && ye((e) => {
				e.own = a;
			}, r);
		} catch (e) {
			R({ raw: I(e) });
			return;
		}
		try {
			we(e.config.fromPure(F(n.config)));
		} catch (e) {
			i && U(r), R(() => s("invalid", { detail: I(e) }));
			return;
		}
		U((e) => {
			e.open = t, e.seen = k();
		});
	}), J = () => v(() => {
		if (q(), A.own !== void 0 && Te()) {
			R(() => void 0);
			try {
				we(F(A.own));
			} catch (e) {
				R(() => s("invalid", { detail: I(e) }));
				return;
			}
			U((e) => {
				e.open = void 0, e.own = void 0, e.seen = void 0;
			});
		}
	}), De = (e) => {
		A.steps.some((t) => t.id === A.open && e(t)) && J(), U((t) => {
			t.steps = t.steps.filter((t) => !e(t));
		});
	}, Oe = ({ status: e }) => e === "pending", Y = () => A.steps.filter(({ id: e, enabled: t }) => t && !B().includes(e)), ke = () => A.steps.filter(({ id: e }) => B().includes(e)), Ae = () => ke().length + Y().length, je = (t) => {
		let { ok: n, cancelled: r, lost: i, forgotten: a, text: o } = t, s = {
			reached: le(e.run.progress()),
			over: i || r && !me(),
			lost: i,
			forgotten: a
		};
		return n ? {
			status: "ok",
			...s
		} : i || !r ? {
			status: "failed",
			note: o,
			...s
		} : {
			status: me() ? "skipped" : "cancelled",
			...s
		};
	}, Me = (t) => {
		try {
			let n = e.config.analyze(e.config.fromPure(F(t.config))), r = n.diagnostics.find((e) => e.severity === "error");
			if (r !== void 0) {
				let e = typeof r.message == "string" ? { key: r.message } : r.message;
				return { note: s("invalid", { detail: e }) };
			}
			return { config: ee(n.config, new Map(A.results)) };
		} catch (e) {
			return { note: s("invalid", { detail: I(e) }) };
		}
	}, Ne = () => new Promise((t) => {
		let n = e.run.onFinish((e) => {
			n(), t(e);
		});
	}), X, Pe = (e, t, n, r) => {
		let i = A.runs ?? [];
		r !== void 0 && !i.some((e) => e.number === r) && U((t) => {
			t.runs = [...i, {
				step: e,
				number: r
			}];
		}), W(e, {
			status: "running",
			note: void 0,
			reached: void 0
		});
		let a = (async () => {
			let i, a = !1;
			try {
				let e = await n;
				if (a = e.cancelled, i = je(e), t !== void 0) {
					let n = new Map(A.results);
					for (let [r, i] of te(t, e)) n.set(r, i);
					U((e) => {
						e.results = [...n];
					});
				}
			} catch (e) {
				i = {
					status: "failed",
					note: { raw: I(e) },
					over: !0
				};
			}
			X = void 0, he(!1);
			let { status: o, note: s, reached: c, lost: l } = i;
			return W(e, {
				status: o,
				note: s,
				reached: c
			}), U((t) => {
				let n = t.runs?.find((e) => e.number === r);
				l && n !== void 0 && (n.stopped ||= a), l || (t.runs = t.runs?.filter((t) => t.number !== r && !(t.step === e && L({ status: o }))));
			}), i;
		})();
		return X = {
			step: e,
			number: r,
			end: a
		}, a;
	}, Fe = async (t) => {
		let { config: n, note: r } = Me(t);
		if (n !== void 0) {
			let r = e.run.start(n), i = v(() => e.run.record()?.startId);
			return Pe(t.id, n, r, i);
		}
		let i = {
			status: "failed",
			note: r
		};
		return W(t.id, {
			...i,
			reached: void 0
		}), i;
	}, Ie = ({ step: e, number: t }, n) => {
		let r = A.steps.find((t) => t.id === e), i = n ?? (r && Me(r).config);
		return Pe(e, i, Ne(), t);
	};
	c(() => {
		let t = e.run.phase() !== "idle", n = e.run.record();
		v(() => {
			let r = n?.runId ?? n?.startId;
			if (!t || X !== void 0 || r === void 0) return;
			let i = A.runs?.find((e) => e.number === r), a = e.store.nodes().some(({ uid: e }) => n?.uids?.includes(e));
			i === void 0 ? a && A.open !== void 0 && Ie({
				step: A.open,
				number: r
			}, n?.config) : Ie(i, n?.config);
		});
	});
	let Z = {
		going: !1,
		asked: !1,
		stop: !1
	};
	c(() => {
		let t = e.run.stopAsked();
		e.run.phase() === "running" && (Z.going = !0), t && !Z.asked && (Z.stop = !0), Z.asked = t;
	});
	let Le = (e) => (t) => {
		for (let n of t.steps) e(n) && Object.assign(n, {
			status: "pending",
			note: void 0,
			reached: void 0
		});
	}, Re = () => {
		H(() => void 0), U((e) => {
			Le(() => !0)(e), e.runs = void 0, e.results = void 0;
		});
	}, ze = ({ status: e, over: t }) => t === !0 || e === "failed" && A.stopOnError, Be = async (t) => {
		if (z()) return;
		if (q(), V(() => t === "start" ? [] : A.steps.filter((e) => e.enabled && L(e)).map(({ id: e }) => e)), Y().length === 0) {
			H(() => s("nothing"));
			return;
		}
		pe(!0), t === "start" ? Re() : (H(() => void 0), U(Le((e) => !L(e) && e.status !== "running")));
		let n = async () => {
			for (;;) {
				let [t] = A.runs ?? [];
				if (X === void 0 && e.run.phase() === "idle") {
					if (t === void 0) return !0;
					Ie(t), e.run.recover(t.number);
				}
				let { step: n, number: r, end: i } = X ?? {}, a = A.runs?.some((e) => e.number === r && e.stopped), o = e.run.stopAsked();
				Z = {
					going: e.run.phase() !== "recovering",
					asked: o,
					stop: !1
				};
				let s = A.steps.some((e) => e.id === n);
				n !== void 0 && s && V([...B().filter((e) => e !== n), n]), ve(!s);
				let c = await (i ?? Ne().then(je));
				ve(!1);
				let l = o || a || r !== void 0 && !Z.going;
				if (c.lost || c.over && (Z.stop || !l)) return !1;
				if (s && !L(c)) {
					if (c.forgotten || c.status === "cancelled") V(() => B().filter((e) => e !== n));
					else if (ze(c)) return !1;
				}
			}
		};
		try {
			if (t === "stop" && !await n()) return;
			for (let e = Y()[0]; e && (q(), V([...B(), e.id]), !ze(await Fe(e))); e = Y()[0]);
		} finally {
			let e = ke().filter(({ status: e }) => e === "ok").length;
			H(() => s("done", {
				ok: e,
				total: Ae()
			})), pe(!1);
		}
	}, Ve = (e) => {
		q(), H(() => void 0), Fe(e);
	}, He = () => {
		he(!0), e.run.stop();
	};
	e.run.onFinish(() => {
		z() || H(() => void 0);
	});
	let Q = document.createElement("div");
	Q.className = "rq-toast", Q.setAttribute("role", "status"), document.body.append(Q);
	let Ue, We = (e, t, n = !1) => {
		Q.textContent = e, Q.toggleAttribute("data-bad", n);
		let { left: r, top: i, bottom: a } = t.getBoundingClientRect(), { width: o, height: s } = Q.getBoundingClientRect(), c = a + P, l = c + s + P <= window.innerHeight, u = window.innerWidth - o - P;
		Q.style.left = `${Math.max(P, Math.min(r, u))}px`, Q.style.top = `${l ? c : i - P - s}px`, window.clearTimeout(Ue), Ue = window.setTimeout(() => Q.textContent = "", oe);
	}, Ge = (t, n, i) => {
		try {
			let a = i();
			if (a.length === 0) throw Error(b("panel.status.noNodes"));
			Se(t, F(e.config.toPure(a))), R(() => void 0), We(r("added", { name: t }), n);
		} catch (e) {
			We(I(e), n, !0);
		}
	};
	e.onDispose(() => {
		window.removeEventListener("pagehide", q), window.clearTimeout(Ue), Q.remove(), v(() => A.open) !== void 0 && J();
	});
	let $ = () => !z() && e.run.phase() === "idle", Ke = () => e.run.endpoint().trim() !== "", qe = () => {
		let e = A.steps.filter(({ enabled: e }) => e);
		return !z() && e.some((e) => !L(e) && e.status !== "running") && e.some(({ id: e, status: t }) => t !== "pending" || A.runs?.some(({ step: t }) => t === e));
	}, Je = (n) => {
		let s = _("<div class=rq-run><div class=rq-actions>"), c = s.firstChild;
		return i(c, o(x, {
			get disabled() {
				return !$() || A.steps.length === 0 || !(n.addressReady?.() ?? Ke());
			},
			onClick: () => {
				n.applyAddress?.(), Be("start");
			},
			get children() {
				return r("run");
			}
		})), i(c, o(x, {
			get disabled() {
				return !qe() || !(n.addressReady?.() ?? Ke());
			},
			onClick: () => {
				n.applyAddress?.(), Be("stop");
			},
			get children() {
				return r("resume");
			}
		})), i(c, o(x, {
			get title() {
				return r("resetHint");
			},
			get disabled() {
				return !$() || A.steps.every(({ status: e }) => e === "pending");
			},
			onClick: Re,
			get children() {
				return [o(T, {
					name: "refresh",
					size: 14
				}), () => r("reset")];
			}
		})), i(c, a(() => z() && !_e(), () => o(x, {
			get disabled() {
				return e.run.stopAsked();
			},
			onClick: He,
			get children() {
				return r("skip");
			}
		}))), i(s, (() => {
			let e = t(() => !!z());
			return () => e() ? (() => {
				let e = _(ie);
				return l(e, () => _e() ? r("waits") : r("badge", {
					at: ke().length,
					total: Ae()
				})), e;
			})() : !1;
		})()), i(s, a(() => $() ? ge() : void 0, (e) => {
			let t = _(ie);
			return l(t, () => b(e())), t;
		})), s;
	}, Ye = (t) => {
		let n = t.nodes.length;
		try {
			let { errors: r } = e.config.analyze(e.config.fromPure(F(t)));
			return {
				nodes: n,
				errors: r
			};
		} catch {
			return {
				nodes: n,
				errors: 1
			};
		}
	};
	e.ui.panelTab({
		id: "queue",
		label: s("tab"),
		Component: () => {
			let g, [v, O] = n(void 0), k = D(() => v()?.parentElement ?? void 0, (e, t) => S(v(), se, () => U((n) => {
				let [r] = n.steps.splice(e, 1);
				r !== void 0 && n.steps.splice(t, 0, r);
			}), (e) => e.dataset.flipKey ?? null)), j = (n) => {
				let s = t(() => Ye(n.step.config)), c = () => A.open === n.step.id, u = () => n.step.status === "running", f = () => u() ? le(e.run.progress()) : n.step.reached, g = () => k.dropIndex() === n.index ? "before" : n.index === A.steps.length - 1 && k.dropIndex() === A.steps.length ? "after" : void 0;
				{
					let e = _("<li class=rq-step tabindex=0><span></span><div class=rq-text><div class=rq-name><span></span></div><p class=rq-meta> · "), v = e.firstChild, y = v.nextSibling, x = y.firstChild, S = x.firstChild, D = x.nextSibling, O = D.firstChild;
					return e.$$keydown = (e) => {
						e.key === "Enter" && e.target === e.currentTarget && Ee(n.step.id);
					}, e.$$click = (e) => {
						e.target.closest(".rq-own") === null && Ee(n.step.id);
					}, h(v, d({
						class: "rq-own rq-grip",
						"attr:role": "button",
						tabindex: "0",
						get "aria-label"() {
							return r("grip");
						},
						get title() {
							return r("grip");
						}
					}, () => k.handlers(n.index)), !1, !0), l(v, o(T, {
						name: "drag-drop",
						size: 18
					})), l(e, o(E, {
						class: "rq-own",
						get checked() {
							return n.step.enabled;
						},
						onChange: (e) => W(n.step.id, { enabled: e }),
						get ariaLabel() {
							return r("enable", { name: n.step.name });
						}
					}), y), l(S, () => n.step.name), i(x, a(() => c(), () => o(w, {
						class: "rq-own",
						get value() {
							return n.step.name;
						},
						get "aria-label"() {
							return r("name");
						},
						onInput: (e) => W(n.step.id, { name: e.currentTarget.value })
					}))), l(D, () => r("nodes", { count: s().nodes }), O), l(D, (() => {
						let e = t(() => s().errors > 0);
						return () => e() ? (() => {
							let e = _("<span class=rq-bad> · ");
							return i(e, () => r("errors", { count: s().errors })), e;
						})() : !1;
					})(), O), i(D, () => r(`status.${n.step.status}`)), i(D, a(() => f(), (e) => [" · ", e])), i(e, o(C, {
						class: "rq-own rq-side rq-play",
						icon: "play",
						get label() {
							return r("runOne");
						},
						get disabled() {
							return !$() || !Ke();
						},
						onClick: () => Ve(n.step)
					})), i(e, o(C, {
						class: "rq-own rq-side rq-remove",
						icon: "x",
						get label() {
							return r("remove");
						},
						get disabled() {
							return u();
						},
						onClick: () => De(({ id: e }) => e === n.step.id)
					})), i(e, a(() => n.step.note, (e) => {
						let t = _("<p class=rq-note>");
						return l(t, () => b(e())), t;
					})), p(() => {
						let t = n.step.id;
						m(e, "data-flip-key", t);
					}), p(() => {
						let t = n.step.status;
						m(e, "data-status", t);
					}), p(() => {
						let t = n.step.enabled ? void 0 : "";
						m(e, "data-off", t);
					}), p(() => {
						let t = k.dragIndex() === n.index ? "" : void 0;
						m(e, "data-dragging", t);
					}), p(() => {
						let t = g();
						m(e, "data-drop", t);
					}), p(() => {
						let t = c() ? "true" : void 0;
						m(e, "aria-current", t);
					}), p(() => {
						let t = r("open", { name: n.step.name });
						m(e, "title", t);
					}), p(() => {
						let e = c() ? "true" : void 0;
						m(S, "aria-hidden", e);
					}), e;
				}
			};
			c(() => {
				let e = v()?.parentElement;
				if (!e) return;
				let t = ({ target: t }) => {
					(t === e || t.matches(ce)) && A.open !== void 0 && J();
				};
				e.addEventListener("click", t), f(() => e.removeEventListener("click", t));
			});
			{
				let e = _("<div class=rq><div class=rq-actions><input type=file accept=.json,application/json multiple hidden>"), t = e.firstChild, n = t.firstChild;
				return y((e) => O(() => e), e), typeof g == "function" ? y(g, n) : g = n, n.$$input = (e) => {
					let t = e.currentTarget.files;
					t !== null && t.length > 0 && Ce(t), e.currentTarget.value = "";
				}, l(t, o(x, {
					onClick: () => g?.click(),
					get children() {
						return [o(T, {
							name: "upload",
							size: 14
						}), () => r("importFiles")];
					}
				}), n), l(t, o(x, {
					get disabled() {
						return !A.steps.some(Oe);
					},
					onClick: () => De(Oe),
					get children() {
						return [o(T, {
							name: "trash",
							size: 14
						}), () => r("clear")];
					}
				}), n), i(e, a(() => A.steps.length > 0, () => (() => {
					let e = _("<ul class=rq-list>");
					return l(e, u(() => A.steps, (e, t) => o(j, {
						step: e,
						get index() {
							return t();
						}
					}))), e;
				})(), () => (() => {
					let e = _("<p class=rq-muted>");
					return l(e, () => r("empty")), e;
				})())), i(e, o(E, {
					get checked() {
						return A.stopOnError;
					},
					onChange: (e) => U((t) => {
						t.stopOnError = e;
					}),
					get label() {
						return r("stopOnError");
					}
				})), i(e, o(Je, {})), i(e, a(() => fe() ?? (M() ? s("full") : void 0), (e) => {
					let t = _("<p class=rq-err role=alert>");
					return l(t, () => b(e())), t;
				})), e;
			}
		},
		order: 45
	}), e.ui.slot("run.controls", (e) => {
		let t = _("<div class=rq-apart>");
		return l(t, o(Je, {
			get addressReady() {
				return e.addressReady;
			},
			get applyAddress() {
				return e.applyAddress;
			}
		})), t;
	});
	let Xe = () => A.steps.find(({ id: e }) => e === A.open)?.name;
	e.ui.slot("stack.summary", () => a(() => A.own !== void 0, () => (() => {
		let e = _("<div class=rq-opened><span>"), t = e.firstChild;
		return l(e, o(T, {
			name: "queue",
			size: 14
		}), t), l(t, () => Xe() ?? r("aside")), i(e, o(C, {
			class: "rq-close",
			icon: "x",
			get label() {
				return r("back");
			},
			onClick: J
		})), p(() => {
			let t = Xe() ?? r("aside");
			m(e, "title", t);
		}), e;
	})())), e.ui.slot("topbar", () => o(C, {
		icon: "queue",
		get label() {
			return r("add");
		},
		get disabled() {
			return e.store.nodes().length === 0;
		},
		onClick: (t) => Ge(xe(), t.currentTarget, () => e.store.nodes())
	})), e.ui.slot("code.actions", (t) => o(C, {
		class: "rq-code",
		icon: "queue",
		get label() {
			return r("addCode");
		},
		onClick: (n) => Ge(xe(), n.currentTarget, () => e.config.parse(t.text()))
	})), e.ui.slot("preset.actions", (t) => o(C, {
		class: "rq-side rq-preset",
		icon: "queue",
		get label() {
			return r("addNamed", { name: t.preset.name });
		},
		onClick: (n) => {
			let { name: r, nodes: i } = t.preset;
			Ge(r, n.currentTarget, () => e.config.sanitize(F(i)));
		}
	}));
} });
s([
	"click",
	"input",
	"keydown"
]);
//#endregion
export { de as default };
