"use client";

import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import styles from "~~/app/showcase/showcase.module.css";

type Look = "before" | "after";
type Appearance = "system" | "light" | "dark";
type Lane = "verified" | "prepaid" | "agent";

const SECTIONS = [
  ["overview", "Overview"],
  ["type", "Type"],
  ["color", "Color"],
  ["buttons", "Buttons"],
  ["cards", "Cards"],
  ["fields", "Fields"],
  ["controls", "Controls"],
  ["icons", "Icons"],
] as const;

const LANES: { id: Lane; title: string; body: string; detail: string }[] = [
  {
    id: "verified",
    title: "Verified card",
    body: "ENS or a .ai Agent ID, with a cap and an allowlist.",
    detail: "bolin.eth can settle 0.01 ETH, or swap on Sepolia when the router is allowlisted.",
  },
  {
    id: "prepaid",
    title: "Prepaid card",
    body: "Stricter lane. One payee, short term, fully funded.",
    detail: "An unverified wallet can open this lane. It cannot name the swap router.",
  },
  {
    id: "agent",
    title: "Agent trade",
    body: "The named identity is the actor. Anvil falls back to a payment.",
    detail: "Anvil has no pool, so the agent path is a payment to Merchant A, not a swap.",
  },
];

const TYPE_SCALE = [
  ["Large title", "34 / 700", "34px", 700],
  ["Title", "28 / 700", "28px", 700],
  ["Headline", "17 / 600", "17px", 600],
  ["Body", "17 / 400", "17px", 400],
  ["Footnote", "13 / 400", "13px", 400],
  ["Caption", "12 / 600", "12px", 600],
] as const;

const useMedia = (query: string) =>
  useSyncExternalStore(
    onChange => {
      const media = window.matchMedia(query);
      media.addEventListener("change", onChange);
      return () => media.removeEventListener("change", onChange);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );

const channel = (hex: string, start: number) => parseInt(hex.slice(start, start + 2), 16) / 255;

const luminance = (hex: string) => {
  const channels = [1, 3, 5].map(start => {
    const value = channel(hex, start);
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
};

const contrast = (foreground: string, background: string) => {
  const lighter = Math.max(luminance(foreground), luminance(background));
  const darker = Math.min(luminance(foreground), luminance(background));
  return (lighter + 0.05) / (darker + 0.05);
};

const Icon = ({ name }: { name: "card" | "check" | "alert" | "menu" | "copy" }) => {
  const paths = {
    card: "M4 8.5h16v9H4z M4 11h16",
    check: "M5 12.5 9 16.5 19 7.5",
    alert: "M12 8v5 M12 16.5v.5",
    menu: "M5 8h14 M5 12h14 M5 16h14",
    copy: "M8 8h10v12H8z M6 6h10",
  };
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
    >
      <path d={paths[name]} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
};

export const Showcase = () => {
  const systemDark = useMedia("(prefers-color-scheme: dark)");
  const [look, setLook] = useState<Look>("after");
  const [appearance, setAppearance] = useState<Appearance>("system");
  const [section, setSection] = useState<string>("overview");
  const [lane, setLane] = useState<Lane>("verified");
  const [name, setName] = useState("");
  const [nameTouched, setNameTouched] = useState(false);
  const [notify, setNotify] = useState(true);
  const [remember, setRemember] = useState(false);
  const [cap, setCap] = useState("0.10");
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuIndex, setMenuIndex] = useState(0);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [alertOpen, setAlertOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState("");
  const [copied, setCopied] = useState("");
  const nameId = useId();
  const helpId = useId();
  const menuRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const resolved = appearance === "system" ? (systemDark ? "dark" : "light") : appearance;
  const selected = LANES.find(item => item.id === lane) ?? LANES[0];
  const nameError =
    name.trim().length === 0 ? "Enter a name." : name.trim().length < 2 ? "Use at least 2 characters." : "";
  const showNameError = nameTouched && nameError !== "";

  const swatches =
    look === "after"
      ? resolved === "dark"
        ? [
            ["Label", "#f5f5f7", "#1c1c1e"],
            ["Secondary", "#aeaeb2", "#1c1c1e"],
            ["Accent", "#409cff", "#1c1c1e"],
            ["Button", "#ffffff", "#0071e3"],
            ["Destructive", "#ff6961", "#1c1c1e"],
          ]
        : [
            ["Label", "#1d1d1f", "#ffffff"],
            ["Secondary", "#6e6e73", "#ffffff"],
            ["Accent", "#0071e3", "#ffffff"],
            ["Button", "#ffffff", "#0071e3"],
            ["Destructive", "#d70015", "#ffffff"],
          ]
      : resolved === "dark"
        ? [
            ["Label", "#f9fbff", "#212638"],
            ["Secondary", "#a3a8b8", "#212638"],
            ["Button", "#212638", "#93bbfb"],
            ["Scaffold blue", "#93bbfb", "#1a1d28"],
          ]
        : [
            ["Label", "#212638", "#ffffff"],
            ["Secondary", "#4a5568", "#ffffff"],
            ["Button", "#212638", "#93bbfb"],
            ["Violet", "#570df8", "#ffffff"],
          ];

  useEffect(() => {
    const nodes = SECTIONS.map(([id]) => document.getElementById(id)).filter((node): node is HTMLElement =>
      Boolean(node),
    );
    const observer = new IntersectionObserver(
      entries => {
        const visible = entries
          .filter(entry => entry.isIntersecting)
          .sort((left, right) => right.intersectionRatio - left.intersectionRatio)[0];
        if (visible?.target.id) setSection(visible.target.id);
      },
      { rootMargin: "-20% 0px -60% 0px", threshold: [0.2, 0.6] },
    );
    nodes.forEach(node => observer.observe(node));
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    const close = (event: MouseEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setMenuOpen(false);
    };
    document.addEventListener("mousedown", close);
    const items = menuRef.current?.querySelectorAll<HTMLButtonElement>("[role='menuitem']");
    items?.[menuIndex]?.focus();
    return () => document.removeEventListener("mousedown", close);
  }, [menuOpen, menuIndex]);

  useEffect(() => {
    const open = sheetOpen || alertOpen;
    const node = dialogRef.current;
    if (!open || !node) return;
    const previous = document.activeElement as HTMLElement | null;
    const focusable = () =>
      [...node.querySelectorAll<HTMLElement>("button, input, [href], [tabindex]:not([tabindex='-1'])")].filter(
        item => !item.hasAttribute("disabled"),
      );
    const items = focusable();
    (alertOpen ? items[0] : items[items.length - 1])?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setSheetOpen(false);
        setAlertOpen(false);
      }
      if (event.key !== "Tab") return;
      const nodes = focusable();
      if (nodes.length === 0) return;
      const first = nodes[0];
      const last = nodes[nodes.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      previous?.focus();
    };
  }, [sheetOpen, alertOpen]);

  const saveReceipt = () => {
    if (saving) return;
    setSaving(true);
    setStatus("");
    window.setTimeout(() => {
      setSaving(false);
      setStatus("Receipt saved.");
    }, 700);
  };

  const copyNumber = async () => {
    const value = "Card 42";
    try {
      await navigator.clipboard.writeText(value);
      setCopied(`Copied ${value}.`);
    } catch {
      setCopied("Clipboard is unavailable. The card number is Card 42.");
    }
    setMenuOpen(false);
  };

  return (
    <div className={styles.root} data-look={look} data-appearance={resolved}>
      <a className={styles.skip} href="#content">
        Skip to content
      </a>
      <header className={styles.bar}>
        <Link href="/" className={styles.wordmark}>
          Clearance Card
        </Link>
        <div className={styles.barEnd}>
          <div className={styles.segment} role="group" aria-label="Comparison">
            {(["before", "after"] as const).map(value => (
              <button key={value} type="button" aria-pressed={look === value} onClick={() => setLook(value)}>
                {value === "before" ? "Before" : "After"}
              </button>
            ))}
          </div>
          <div className={styles.segment} role="group" aria-label="Appearance">
            {(["system", "light", "dark"] as const).map(value => (
              <button
                key={value}
                type="button"
                aria-pressed={appearance === value}
                onClick={() => setAppearance(value)}
              >
                {value[0].toUpperCase() + value.slice(1)}
              </button>
            ))}
          </div>
        </div>
      </header>
      <nav className={styles.sectionRail} aria-label="Sections">
        {SECTIONS.map(([id, label]) => (
          <a key={id} href={`#${id}`} onClick={() => setSection(id)}>
            {label}
          </a>
        ))}
      </nav>
      <div className={styles.frame}>
        <nav className={styles.side} aria-label="Sections">
          {SECTIONS.map(([id, label]) => (
            <a
              key={id}
              href={`#${id}`}
              aria-current={section === id ? "true" : undefined}
              onClick={() => setSection(id)}
            >
              {label}
            </a>
          ))}
        </nav>
        <div className={styles.content} id="content">
          <section className={styles.hero} id="overview" aria-labelledby="overview-title">
            <p className={styles.kicker}>Interface specimen</p>
            <h1 className={styles.display} id="overview-title">
              Clearance
            </h1>
            <p className={styles.actor}>{look === "after" ? "bolin.eth" : "Wallet 0x0985…d17F"}</p>
            <p className={styles.lede}>
              {look === "after"
                ? "One quiet surface for an identity-gated card. Before is the Scaffold-ETH skin. After is the same set of controls, tuned for type size, contrast, hit area, and a single primary action."
                : "Scaffold-ETH skin: saturated blue, tighter type, and color used in more than one role. Switch to After to compare the same controls."}
            </p>
            <div className={styles.actions}>
              <button type="button" className={`${styles.btn} ${styles.btnPrimary}`} onClick={() => setSheetOpen(true)}>
                Choose a Lane…
              </button>
              <button type="button" className={styles.btn} onClick={saveReceipt} disabled={saving} aria-busy={saving}>
                {saving ? "Saving…" : "Save Receipt"}
              </button>
            </div>
            <p className={styles.live} role="status">
              {status}
            </p>
          </section>

          <section className={styles.panel} id="type" aria-labelledby="type-title">
            <h2 className={styles.sectionTitle} id="type-title">
              Type
            </h2>
            <p className={styles.sectionLead}>
              System stack only. Body stays at 17 px, above the 11 pt mobile minimum and the 13 pt desktop default.
              Weights stay at Regular and above.
            </p>
            <div className={styles.typeList}>
              {TYPE_SCALE.map(([label, meta, size, weight]) => (
                <div className={styles.typeRow} key={label}>
                  <span className={styles.typeMeta}>{meta}</span>
                  <strong style={{ fontSize: size, fontWeight: weight }}>{label}</strong>
                </div>
              ))}
            </div>
          </section>

          <section className={styles.panel} id="color" aria-labelledby="color-title">
            <h2 className={styles.sectionTitle} id="color-title">
              Color
            </h2>
            <p className={styles.sectionLead}>
              Each swatch prints its contrast against the surface it sits on. 4.5:1 is the floor for text at this size.
              Accent means a link or a primary action, not decoration.
            </p>
            <div className={styles.swatches}>
              {swatches.map(([label, foreground, background]) => {
                const ratio = contrast(foreground, background);
                const pass = ratio >= 4.5;
                return (
                  <div className={styles.swatch} key={label}>
                    <div className={styles.chip} style={{ background, color: foreground }}>
                      <span style={{ display: "grid", placeItems: "center", height: "100%", fontWeight: 650 }}>
                        {label}
                      </span>
                    </div>
                    <strong>{label}</strong>
                    <span>
                      {foreground} on {background}
                    </span>
                    <span className={pass ? styles.pass : styles.fail}>
                      {ratio.toFixed(2)}:1 {pass ? "Pass" : "Fail"}
                    </span>
                  </div>
                );
              })}
            </div>
          </section>

          <section className={styles.panel} id="buttons" aria-labelledby="buttons-title">
            <h2 className={styles.sectionTitle} id="buttons-title">
              Buttons
            </h2>
            <p className={styles.sectionLead}>
              One filled action. The ellipsis means another step. Destructive actions stay out of the filled style until
              the alert confirms them.
            </p>
            <div className={styles.actions}>
              <button type="button" className={`${styles.btn} ${styles.btnPrimary}`} onClick={() => setSheetOpen(true)}>
                Choose a Lane…
              </button>
              <button type="button" className={styles.btn} onClick={() => setStatus("Held. No settlement hash yet.")}>
                Hold Payment
              </button>
              <button type="button" className={`${styles.btn} ${styles.btnDanger}`} onClick={() => setAlertOpen(true)}>
                Delete Card…
              </button>
              <button type="button" className={styles.btn} disabled>
                Waiting for Hash
              </button>
            </div>
          </section>

          <section className={styles.panel} id="cards" aria-labelledby="cards-title">
            <h2 className={styles.sectionTitle} id="cards-title">
              Cards
            </h2>
            <p className={styles.sectionLead}>
              Select a lane. The choice is a radio, so the keyboard moves with the arrow keys.
            </p>
            <div className={styles.cards} role="radiogroup" aria-label="Card lane">
              {LANES.map(item => (
                <label key={item.id} className={styles.card} data-selected={lane === item.id ? "yes" : "no"}>
                  <input
                    type="radio"
                    name="lane"
                    value={item.id}
                    checked={lane === item.id}
                    onChange={() => setLane(item.id)}
                  />
                  <div className={styles.cardTitle}>{item.title}</div>
                  <p className={styles.cardBody}>{item.body}</p>
                  {lane === item.id ? <div className={styles.mark}>Selected</div> : null}
                </label>
              ))}
            </div>
            <div className={styles.detail} aria-live="polite">
              <strong>{selected.title}</strong>
              <p className={styles.cardBody}>{selected.detail}</p>
            </div>
          </section>

          <section className={styles.panel} id="fields" aria-labelledby="fields-title">
            <h2 className={styles.sectionTitle} id="fields-title">
              Fields
            </h2>
            <p className={styles.sectionLead}>
              The field checks as you type. The message says what to fix, not only a red border.
            </p>
            <label className={styles.field} htmlFor={nameId}>
              <span>Identity name</span>
              <input
                id={nameId}
                className={styles.input}
                value={name}
                placeholder="bolin.eth"
                aria-invalid={showNameError}
                aria-describedby={helpId}
                onBlur={() => setNameTouched(true)}
                onChange={event => {
                  setName(event.target.value);
                  setNameTouched(true);
                }}
              />
            </label>
            <p id={helpId} className={styles.help} data-tone={showNameError ? "err" : "ok"}>
              {showNameError
                ? nameError
                : name.trim().length >= 2
                  ? `${name.trim()} is ready to present.`
                  : "A primary ENS name or a .ai Agent ID."}
            </p>
          </section>

          <section className={styles.panel} id="controls" aria-labelledby="controls-title">
            <h2 className={styles.sectionTitle} id="controls-title">
              Controls
            </h2>
            <div className={styles.row}>
              <div>
                <strong>Notify on settlement</strong>
                <div className={styles.help}>
                  {notify ? "On. A receipt stays on this page." : "Off. No receipt notice."}
                </div>
              </div>
              <button
                type="button"
                className={styles.switch}
                role="switch"
                aria-checked={notify}
                aria-label="Notify on settlement"
                onClick={() => setNotify(value => !value)}
              >
                <i />
              </button>
            </div>
            <label className={styles.check}>
              <input type="checkbox" checked={remember} onChange={event => setRemember(event.target.checked)} />
              Remember Merchant A on this card
            </label>
            <label className={styles.field}>
              <span>Spending cap, {Number(cap).toFixed(2)} ETH</span>
              <input
                className={styles.slider}
                type="range"
                min="0.01"
                max="0.5"
                step="0.01"
                value={cap}
                onChange={event => setCap(event.target.value)}
              />
            </label>
            <div className={styles.menuWrap} ref={menuRef}>
              <button
                type="button"
                className={styles.btn}
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                onClick={() => {
                  setMenuOpen(open => !open);
                  setMenuIndex(0);
                }}
                onKeyDown={event => {
                  if (event.key === "ArrowDown") {
                    event.preventDefault();
                    setMenuOpen(true);
                  }
                }}
              >
                Card Actions
              </button>
              {menuOpen ? (
                <ul className={styles.menu} role="menu">
                  {(
                    [
                      { label: "Copy Card Number", danger: false, run: copyNumber },
                      {
                        label: "Hold Payment",
                        danger: false,
                        run: () => {
                          setStatus("Held. No settlement hash yet.");
                          setMenuOpen(false);
                        },
                      },
                      {
                        label: "Delete Card…",
                        danger: true,
                        run: () => {
                          setMenuOpen(false);
                          setAlertOpen(true);
                        },
                      },
                    ] as const
                  ).map((item, index) => (
                    <li key={item.label} role="none">
                      <button
                        type="button"
                        role="menuitem"
                        data-danger={item.danger ? "yes" : "no"}
                        data-active={menuIndex === index ? "yes" : "no"}
                        onMouseEnter={() => setMenuIndex(index)}
                        onClick={() => item.run()}
                        onKeyDown={event => {
                          if (event.key === "ArrowDown") {
                            event.preventDefault();
                            setMenuIndex(current => (current + 1) % 3);
                          }
                          if (event.key === "ArrowUp") {
                            event.preventDefault();
                            setMenuIndex(current => (current + 2) % 3);
                          }
                          if (event.key === "Escape") setMenuOpen(false);
                        }}
                      >
                        {item.label}
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
            <p className={styles.live} role="status">
              {copied}
            </p>
          </section>

          <section className={styles.panel} id="icons" aria-labelledby="icons-title">
            <h2 className={styles.sectionTitle} id="icons-title">
              Icons
            </h2>
            <p className={styles.sectionLead}>
              Each symbol has a text label. The icon is not the only name of the action.
            </p>
            <div className={styles.icons}>
              <button
                type="button"
                className={`${styles.btn} ${styles.iconBtn}`}
                aria-label="Copy card number"
                onClick={copyNumber}
              >
                <Icon name="copy" />
              </button>
              <button type="button" className={styles.btn} onClick={() => setStatus("Card marked checked.")}>
                <Icon name="check" /> Mark Checked
              </button>
              <button type="button" className={styles.btn} onClick={() => setAlertOpen(true)}>
                <Icon name="alert" /> Review Delete
              </button>
              <button type="button" className={styles.btn} onClick={() => setSheetOpen(true)}>
                <Icon name="card" /> Open Lane
              </button>
              <button
                type="button"
                className={`${styles.btn} ${styles.iconBtn}`}
                aria-label="Open card actions"
                onClick={() => setMenuOpen(true)}
              >
                <Icon name="menu" />
              </button>
            </div>
          </section>
        </div>
      </div>

      {sheetOpen ? (
        <div className={styles.backdrop} onMouseDown={() => setSheetOpen(false)}>
          <div
            className={styles.sheet}
            role="dialog"
            aria-modal="true"
            aria-labelledby="sheet-title"
            ref={dialogRef}
            onMouseDown={event => event.stopPropagation()}
          >
            <h2 id="sheet-title">Choose a lane</h2>
            <p>The lane is stored on this page only. It does not send a transaction.</p>
            <div className={styles.cards}>
              {LANES.map(item => (
                <label key={item.id} className={styles.card} data-selected={lane === item.id ? "yes" : "no"}>
                  <input
                    type="radio"
                    name="sheet-lane"
                    value={item.id}
                    checked={lane === item.id}
                    onChange={() => setLane(item.id)}
                  />
                  <div className={styles.cardTitle}>{item.title}</div>
                </label>
              ))}
            </div>
            <div className={styles.sheetActions}>
              <button type="button" className={styles.btn} onClick={() => setSheetOpen(false)}>
                Cancel
              </button>
              <button
                type="button"
                className={`${styles.btn} ${styles.btnPrimary}`}
                onClick={() => {
                  setSheetOpen(false);
                  setStatus(`${selected.title} selected.`);
                }}
              >
                Use Lane
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {alertOpen ? (
        <div className={styles.backdrop}>
          <div
            className={styles.alert}
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="alert-title"
            aria-describedby="alert-body"
            ref={dialogRef}
          >
            <h2 id="alert-title">Delete this card?</h2>
            <p id="alert-body">This removes the specimen card from the page. It does not call the contract.</p>
            <div className={styles.alertActions}>
              <button type="button" className={styles.btn} onClick={() => setAlertOpen(false)}>
                Cancel
              </button>
              <button
                type="button"
                className={styles.btn}
                onClick={() => {
                  setAlertOpen(false);
                  setStatus("Card removed from this page.");
                  setLane("verified");
                }}
              >
                Delete Card
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
};
