"use client";
import { type ReactNode, useRef, useState } from "react";
import {
  INSTALL_STEPS,
  PLACEMENT_STORY,
  PLACEMENTS,
  type Placement,
} from "./content";
import styles from "./install-story.module.css";
import theme from "./theme.module.css";
import { useInView } from "./use-in-view";

export function InstallStory() {
  const [placement, setPlacement] = useState<Placement>("local");
  const listRef = useRef<HTMLOListElement>(null);
  const isInView = useInView(listRef);
  const story = PLACEMENT_STORY[placement];
  return (
    <ol ref={listRef} className={styles.line} data-lowering={isInView}>
      <Stop
        title="It checks Docker"
        text="Then a setup page opens in your browser. It runs on your own machine, and only the link in your terminal opens it."
      >
        <div className={styles.load}>
          <strong>Docker is ready</strong>
          <p>Compose found, engine running. Opening the setup page.</p>
        </div>
      </Stop>
      <Stop title="You answer a few questions" text={story.answer}>
        <PlacementLoad placement={placement} onChange={setPlacement} />
      </Stop>
      <Stop
        title="It installs"
        text="Four steps, with live progress on the page. If one fails, you see why and can try again."
      >
        <InstallStack />
      </Stop>
      <Stop title="You sign in" text={story.signIn}>
        <SignInLoad placement={placement} />
      </Stop>
    </ol>
  );
}

type StopProps = { title: string; text: string; children: ReactNode };

function Stop({ title, text, children }: StopProps) {
  return (
    <li className={styles.stop}>
      <div className={styles.lift}>
        <span className={styles.rope} />
        {children}
      </div>
      <div className={styles.caption}>
        <h3>{title}</h3>
        <p>{text}</p>
      </div>
    </li>
  );
}

type PlacementLoadProps = {
  placement: Placement;
  onChange: (placement: Placement) => void;
};

function PlacementLoad({ placement, onChange }: PlacementLoadProps) {
  return (
    <div className={styles.load}>
      <fieldset>
        <legend>Where should it run?</legend>
        {PLACEMENTS.map((option) => (
          <label key={option} className={styles.option}>
            <input
              type="radio"
              name="placement"
              value={option}
              checked={option === placement}
              onChange={() => onChange(option)}
            />
            {PLACEMENT_STORY[option].label}
          </label>
        ))}
      </fieldset>
      <p className={styles.then}>Then it asks for:</p>
      <ul aria-live="polite">
        {PLACEMENT_STORY[placement].questions.map((question) => (
          <li key={question}>{question}</li>
        ))}
      </ul>
    </div>
  );
}

function InstallStack() {
  return (
    <ol className={styles.stack}>
      {INSTALL_STEPS.map(({ label, color }) => (
        <li key={label} className={theme[color]}>
          {label}
          <span>Done</span>
        </li>
      ))}
    </ol>
  );
}

function SignInLoad({ placement }: { placement: Placement }) {
  if (placement === "domain") {
    return (
      <div className={styles.load}>
        <strong>Check your inbox</strong>
        <p>Your sign-in code is on its way.</p>
      </div>
    );
  }
  return (
    <div className={styles.load}>
      <strong>Your sign-in code</strong>
      <code className={styles.code}>4827 1935</code>
      <p>An example. A real one works for 5 minutes.</p>
    </div>
  );
}
