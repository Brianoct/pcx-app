import { ACCESS_GROUPS } from '../roleAccess';

// Secciones de la app agrupadas como el menú, con una casilla por permiso.
export default function AccessGrid({ access, onToggle }) {
  return (
    <div className="ad-access">
      {ACCESS_GROUPS.map((group) => (
        <fieldset key={group.label}>
          <legend>{group.label}</legend>
          {group.keys.map((field) => (
            <label key={field.key}>
              <input type="checkbox" checked={Boolean(access?.[field.key])} onChange={() => onToggle(field.key)} />
              {field.label}
            </label>
          ))}
        </fieldset>
      ))}
    </div>
  );
}
