import { cn } from "@/lib/cn";
import styles from "./command-doors.module.css";
import { COMMANDS } from "./content";
import { CopyButton } from "./copy-button";
import theme from "./theme.module.css";

export function CommandDoors() {
  return (
    <ul className={styles.doors}>
      {COMMANDS.map(({ name, command, description, color }) => (
        <li key={name} className={cn(styles.door, theme[color])}>
          <div>
            <h3>
              <code>{name}</code>
            </h3>
            <p>{description}</p>
          </div>
          <div className={styles.full}>
            <code>{command}</code>
            <CopyButton text={command} className={styles.copy} />
          </div>
        </li>
      ))}
    </ul>
  );
}
