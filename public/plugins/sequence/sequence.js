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
var u = r.list;
r.mergeProps, r.next, r.omitProps, r.onCleanup, r.portal, r.profileComponent, r.profileCreated, r.profileDisposed, r.profileHook, r.profileReran, r.profileWrote, r.provideContext, r.readonly, r.reconcileArrays, r.render;
var d = r.renderEffect;
r.repeat, r.root, r.runWithOwner, r.runWithSignalFrame, r.selector;
var f = r.setAttribute;
r.setAttributeNS, r.setBoolAttribute, r.setProfileHook, r.signal, r.splitProps, r.spread, r.startProfileSession, r.stopProfileSession;
var p = r.store;
r.style, r.submitProfileSession;
var m = r.template;
r.templateMathML, r.templateSVG, r.templateWithTextNodes, r.toggleClass, r.trigger;
var h = r.untrack, g = r.use;
r.useContext, r.withReloadScope;
//#endregion
//#region sdk/index.ts
var _ = (e) => e, v = /* @__PURE__ */ new Map([
	["folder_reader", "path"],
	["unarchive", "path"],
	["psd_postprocess", "source_path"]
]), y = (e) => e.replace(/^(\.\/+)+|\/+$/g, ""), b = (e, t) => t.type === e && !t.meta?.disabled && typeof t.options.path == "string" ? y(t.options.path) : void 0, x = (e) => {
	let t = !1;
	return e.map((e) => {
		t ||= b("folder_reader", e) !== void 0;
		let n = t ? b("folder_writer", e) : void 0;
		return n !== void 0 && (t = !1), n;
	});
}, S = (e, t) => {
	let n = y(e), r = [...t].sort(([e], [t]) => t.length - e.length).find(([e]) => `${n}/`.startsWith(`${e}/`));
	if (r === void 0) return e;
	let [i, a] = r;
	return a + n.slice(i.length);
}, C = (e, t) => {
	let n = new Map(t), r = x(e.nodes), i = (t) => {
		let i = r[e.nodes.indexOf(t)];
		i !== void 0 && n.set(i, i);
		let a = v.get(t.type) ?? "", o = t.options[a];
		if (typeof o != "string") return t;
		let s = {
			...t.options,
			[a]: S(o, n)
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
}, w = (e, { ok: t, warnings: n = [] }) => {
	let r = x(e.nodes), i = /* @__PURE__ */ new Map();
	for (let t of e.preprocess) {
		let e = b("cleandir", t);
		e !== void 0 && i.set(e, e);
	}
	for (let { code: e, at: t, params: a } of n) {
		let n = r[t.index ?? -1];
		e === "output_exists" && n !== void 0 && typeof a.result == "string" && i.set(n, a.result);
	}
	let a = /* @__PURE__ */ new Map();
	for (let e of r) {
		if (e === void 0) continue;
		let n = S(e, i);
		(t || n !== e) && a.set(e, n);
	}
	return a;
}, T = "state", E = {
	en: {
		tab: "Sequence",
		empty: "No steps yet. Add the current stack, or import config files.",
		addCurrent: "Add current stack",
		importFiles: "Import configs…",
		stopOnError: "Stop at the first failure",
		run: "Run sequence",
		stop: "Stop",
		stepOf: "Step {n} of {total}: {name}",
		nodes: "{count} nodes",
		errors: "{count} errors",
		enable: "Include {name} in the sequence",
		name: "Step name",
		up: "Move up",
		down: "Move down",
		load: "Load into the editor",
		update: "Replace with the current stack",
		remove: "Remove step",
		status: {
			pending: "waiting",
			running: "running",
			ok: "done",
			failed: "failed",
			cancelled: "stopped"
		},
		invalid: "The config is invalid: {detail}",
		badFile: "{file}: {detail}",
		stepName: "Step {n}",
		badge: "Sequence {done}/{total}",
		done: "Sequence finished: {ok} of {total} steps done",
		nothing: "Nothing to run: no step is switched on"
	},
	ru: {
		tab: "Последовательность",
		empty: "Шагов пока нет. Добавьте текущий стек или импортируйте файлы конфигов.",
		addCurrent: "Добавить текущий стек",
		importFiles: "Импорт конфигов…",
		stopOnError: "Остановиться на первой ошибке",
		run: "Запустить по очереди",
		stop: "Стоп",
		stepOf: "Шаг {n} из {total}: {name}",
		nodes: "нод: {count}",
		errors: "ошибок: {count}",
		enable: "Включить {name} в последовательность",
		name: "Название шага",
		up: "Выше",
		down: "Ниже",
		load: "Загрузить в редактор",
		update: "Заменить текущим стеком",
		remove: "Убрать шаг",
		status: {
			pending: "ждёт",
			running: "идёт",
			ok: "готово",
			failed: "ошибка",
			cancelled: "остановлен"
		},
		invalid: "Конфиг некорректен: {detail}",
		badFile: "{file}: {detail}",
		stepName: "Шаг {n}",
		badge: "Последовательность {done}/{total}",
		done: "Последовательность завершена: готово шагов — {ok} из {total}",
		nothing: "Запускать нечего: ни один шаг не включён"
	}
}, D = (e, t = "") => Object.entries(e).reduce((e, [n, r]) => {
	let i = t === "" ? n : `${t}.${n}`;
	return typeof r == "string" ? {
		...e,
		[i]: r
	} : {
		...e,
		...D(r, i)
	};
}, {}), O = "\n.rsq { display: flex; flex-direction: column; gap: var(--space-3); min-width: 0; }\n.rsq-actions { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-2); }\n.rsq-list { display: flex; flex-direction: column; gap: var(--space-2); margin: 0; padding: 0; list-style: none; }\n.rsq-step { display: flex; flex-direction: column; gap: var(--space-2); min-width: 0; padding: var(--space-2) var(--space-3); background: var(--color-surface-strong); border: 1px solid var(--color-border); border-radius: var(--radius-md); }\n.rsq-step[data-status=\"running\"] { border-color: var(--color-primary); }\n.rsq-step[data-status=\"ok\"] { border-color: color-mix(in srgb, var(--color-success) 55%, var(--color-border)); }\n.rsq-step[data-status=\"failed\"] { border-color: var(--color-danger); }\n.rsq-step[data-off] { opacity: .55; }\n.rsq-head, .rsq-tools { display: flex; align-items: center; min-width: 0; gap: var(--space-2); }\n.rsq-head > .rsq-name { flex: 1; }\n.rsq-tools { flex-wrap: wrap; row-gap: var(--space-2); }\n.rsq-buttons { display: flex; flex: none; gap: var(--space-1); margin-left: auto; }\n.rsq-status { flex: none; color: var(--color-text-muted); font-size: var(--font-size-sm); }\n.rsq-step[data-status=\"failed\"] .rsq-status { color: var(--color-danger); }\n.rsq-meta { flex: none; margin: 0; white-space: nowrap; color: var(--color-text-muted); font-size: var(--font-size-sm); }\n.rsq-meta[data-bad] { color: var(--color-danger); }\n.rsq-note, .rsq-err { margin: 0; color: var(--color-danger); font-size: var(--font-size-sm); overflow-wrap: anywhere; }\n.rsq-muted, .rsq-progress { margin: 0; color: var(--color-text-muted); font-size: var(--font-size-sm); }\n.rsq-badge { display: inline-flex; align-items: center; height: 24px; padding: 0 var(--space-2); color: var(--color-text); font-size: var(--font-size-sm); background: color-mix(in srgb, var(--color-primary) 40%, transparent); border-radius: var(--radius-sm); white-space: nowrap; }\n", k = _({ activate(e) {
	e.i18n.add("en", D(E.en)), e.i18n.add("ru", D(E.ru)), e.ui.styles(O);
	let { Button: r, IconButton: s, Input: _, Icon: v } = e.ui.kit, y = e.ui.kit.Switch, b = (t, n) => e.i18n.t(t, n), x = p((() => {
		let t = e.storage.getJson(T);
		return {
			steps: (Array.isArray(t?.steps) ? t.steps : []).map((e) => ({
				...e,
				status: e.status === "running" ? "pending" : e.status
			})),
			stopOnError: t?.stopOnError ?? !0
		};
	})()), [S, k] = n(""), [A, j] = n(!1), [M, N] = n({
		at: 0,
		total: 0,
		name: ""
	}), P = !1, [F, I] = n(0), L = (e) => {
		e(x), I(F() + 1);
	};
	c(() => {
		F(), h(() => e.storage.set(T, JSON.stringify(x)));
	});
	let R = (e) => x.steps.findIndex((t) => t.id === e), z = (e, t) => L((n) => {
		let r = n.steps.findIndex((t) => t.id === e);
		r !== -1 && Object.assign(n.steps[r], t);
	}), B = () => typeof crypto < "u" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`, V = () => JSON.parse(JSON.stringify(e.config.toPure(e.store.nodes()))), H = (e, t) => L((n) => {
		n.steps.push({
			id: B(),
			name: e,
			enabled: !0,
			config: t,
			status: "pending",
			note: ""
		});
	}), U = () => {
		k(""), H(b("stepName", { n: x.steps.length + 1 }), V());
	}, W = async (t) => {
		k("");
		for (let n of Array.from(t)) try {
			let t = e.config.parse(await n.text()), r = JSON.parse(JSON.stringify(e.config.toPure(t)));
			H(n.name.replace(/\.json$/i, ""), r);
		} catch (e) {
			k(() => b("badFile", {
				file: n.name,
				detail: e instanceof Error ? e.message : String(e)
			}));
		}
	}, G = (e, t) => L((n) => {
		let r = n.steps.findIndex((t) => t.id === e), i = r + t;
		if (r === -1 || i < 0 || i >= n.steps.length) return;
		let [a] = n.steps.splice(r, 1);
		n.steps.splice(i, 0, a);
	}), K = (e) => L((t) => {
		t.steps = t.steps.filter((t) => t.id !== e);
	}), q = (t) => {
		let n = x.steps[R(t)];
		if (n !== void 0) {
			k("");
			try {
				e.config.replaceStack(e.config.fromPure(n.config));
			} catch (e) {
				k(() => b("invalid", { detail: e instanceof Error ? e.message : String(e) }));
			}
		}
	}, J = async () => {
		if (A()) return;
		let t = x.steps.filter((e) => e.enabled).map((e) => e.id);
		if (t.length === 0) {
			k(() => b("nothing"));
			return;
		}
		k(""), P = !1, j(!0);
		for (let e of t) z(e, {
			status: "pending",
			note: ""
		});
		let n = 0, r = /* @__PURE__ */ new Map();
		try {
			for (let [i, a] of t.entries()) {
				if (P) break;
				let o = x.steps[R(a)];
				if (o === void 0) continue;
				N({
					at: i + 1,
					total: t.length,
					name: o.name
				}), z(a, { status: "running" });
				let s;
				try {
					let t = e.config.analyze(e.config.fromPure(o.config));
					if (t.errors > 0) {
						let e = t.diagnostics.find((e) => e.severity === "error");
						throw Error(e === void 0 ? "invalid" : b("errors", { count: t.errors }));
					}
					s = C(t.config, r);
				} catch (e) {
					if (z(a, {
						status: "failed",
						note: b("invalid", { detail: e instanceof Error ? e.message : String(e) })
					}), x.stopOnError) break;
					continue;
				}
				try {
					let t = await e.run.start(s);
					if (r = new Map([...r, ...w(s, t)]), t.cancelled) {
						z(a, { status: "cancelled" });
						break;
					}
					if (t.ok) n += 1, z(a, { status: "ok" });
					else if (z(a, {
						status: "failed",
						note: e.i18n.t("status.failed")
					}), x.stopOnError) break;
				} catch (e) {
					z(a, {
						status: "failed",
						note: e instanceof Error ? e.message : String(e)
					});
					break;
				}
			}
		} finally {
			j(!1), k(() => b("done", {
				ok: n,
				total: t.length
			}));
		}
	}, Y = () => {
		P = !0, e.run.stop();
	}, X = (t) => {
		try {
			let n = e.config.analyze(e.config.fromPure(t));
			return {
				nodes: t.nodes.length,
				errors: n.errors
			};
		} catch {
			return {
				nodes: t.nodes.length,
				errors: 1
			};
		}
	}, Z = (e) => {
		let n = t(() => X(e.step.config));
		{
			let r = m("<li class=rsq-step><div class=rsq-head><span class=rsq-status></span></div><div class=rsq-tools><p class=rsq-meta></p><div class=rsq-buttons>"), a = r.firstChild, c = a.firstChild, u = a.nextSibling.firstChild, p = u.nextSibling;
			return l(a, o(y, {
				get checked() {
					return e.step.enabled;
				},
				onChange: (t) => z(e.step.id, { enabled: t }),
				get ariaLabel() {
					return b("enable", { name: e.step.name });
				}
			}), c), l(a, o(_, {
				class: "rsq-name",
				get value() {
					return e.step.name;
				},
				get "aria-label"() {
					return b("name");
				},
				get disabled() {
					return A();
				},
				onInput: (t) => z(e.step.id, { name: t.currentTarget.value })
			}), c), l(c, () => b(`status.${e.step.status}`)), i(u, () => b("nodes", { count: n().nodes })), i(u, (() => {
				let e = t(() => n().errors > 0);
				return () => e() ? [" · ", () => b("errors", { count: n().errors })] : !1;
			})()), i(p, o(s, {
				icon: "arrow-up",
				get label() {
					return b("up");
				},
				get disabled() {
					return A() || e.index === 0;
				},
				onClick: () => G(e.step.id, -1)
			})), i(p, o(s, {
				icon: "arrow-down",
				get label() {
					return b("down");
				},
				get disabled() {
					return A() || e.index === x.steps.length - 1;
				},
				onClick: () => G(e.step.id, 1)
			})), i(p, o(s, {
				icon: "pencil",
				get label() {
					return b("load");
				},
				get disabled() {
					return A();
				},
				onClick: () => q(e.step.id)
			})), i(p, o(s, {
				icon: "refresh",
				get label() {
					return b("update");
				},
				get disabled() {
					return A();
				},
				onClick: () => z(e.step.id, { config: V() })
			})), i(p, o(s, {
				icon: "trash",
				get label() {
					return b("remove");
				},
				get disabled() {
					return A();
				},
				onClick: () => K(e.step.id)
			})), i(r, (() => {
				let n = t(() => e.step.note !== "");
				return () => n() ? (() => {
					let t = m("<p class=rsq-note>");
					return l(t, () => e.step.note), t;
				})() : !1;
			})()), d(() => {
				let t = e.step.status;
				f(r, "data-status", t);
			}), d(() => {
				let t = e.step.enabled ? void 0 : "";
				f(r, "data-off", t);
			}), d(() => {
				let e = n().errors > 0 ? "" : void 0;
				f(u, "data-bad", e);
			}), r;
		}
	};
	e.ui.panelTab({
		id: "sequence",
		label: e.i18n.text("tab"),
		Component: () => {
			let e;
			{
				let n = m("<div class=rsq><div class=rsq-actions><input type=file accept=.json,application/json multiple hidden></div><div class=rsq-actions>"), s = n.firstChild, c = s.firstChild, d = s.nextSibling;
				return typeof e == "function" ? g(e, c) : e = c, c.$$input = (e) => {
					let t = e.currentTarget.files;
					t !== null && t.length > 0 && W(t), e.currentTarget.value = "";
				}, l(s, o(r, {
					get disabled() {
						return A();
					},
					onClick: U,
					get children() {
						return [o(v, {
							name: "plus",
							size: 14
						}), () => b("addCurrent")];
					}
				}), c), l(s, o(r, {
					get disabled() {
						return A();
					},
					onClick: () => e?.click(),
					get children() {
						return [o(v, {
							name: "upload",
							size: 14
						}), () => b("importFiles")];
					}
				}), c), l(n, a(() => x.steps.length > 0, () => (() => {
					let e = m("<ul class=rsq-list>");
					return l(e, u(() => x.steps, (e, t) => o(Z, {
						step: e,
						get index() {
							return t();
						}
					}))), e;
				})(), () => (() => {
					let e = m("<p class=rsq-muted>");
					return l(e, () => b("empty")), e;
				})()), d), l(n, o(y, {
					get checked() {
						return x.stopOnError;
					},
					onChange: (e) => L((t) => {
						t.stopOnError = e;
					}),
					get label() {
						return b("stopOnError");
					}
				}), d), i(d, o(r, {
					variant: "primary",
					get disabled() {
						return A() || x.steps.length === 0;
					},
					onClick: () => void J(),
					get children() {
						return [o(v, {
							name: "play",
							size: 14
						}), () => b("run")];
					}
				})), i(d, o(r, {
					get disabled() {
						return !A();
					},
					onClick: Y,
					get children() {
						return [o(v, {
							name: "stop",
							size: 14
						}), () => b("stop")];
					}
				})), i(n, (() => {
					let e = t(() => !!A());
					return () => e() ? (() => {
						let e = m("<p class=rsq-progress role=status>");
						return l(e, () => b("stepOf", {
							n: M().at,
							total: M().total,
							name: M().name
						})), e;
					})() : !1;
				})()), i(n, (() => {
					let e = t(() => S() !== "");
					return () => e() ? (() => {
						let e = m("<p class=rsq-err role=alert>");
						return l(e, S), e;
					})() : !1;
				})()), n;
			}
		},
		order: 45
	}), e.ui.slot("topbar", () => a(A, () => (() => {
		let e = m("<span class=rsq-badge role=status>");
		return l(e, () => b("badge", {
			done: M().at,
			total: M().total
		})), e;
	})()));
} });
s(["input"]);
//#endregion
export { k as default };
