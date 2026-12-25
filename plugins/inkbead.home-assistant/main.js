// Not what keeps the house shut, such as locks, alarms and garage doors: those should not be one tap away.
const SWITCHES = ["light", "switch", "fan", "input_boolean", "cover", "media_player"];
const DOORS = ["door", "garage", "gate"];
const address = ({ https, host }, path) => `${https ? "https" : "http"}://${host}/api/${path}`;
const Authorization = "Bearer {{secrets.token}}";

const words = (state) => {
  const text = state.replaceAll("_", " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
};

export default {
  async refresh(ctx) {
    const { entity, cardWhen } = ctx.settings;
    const res = await ctx.fetch(address(ctx.settings, `states/${entity}`), { headers: { Authorization } });
    if (res.status === 404) throw new Error(`Home Assistant has no ${entity}.`);
    if (!res.ok) throw new Error(`Home Assistant answered ${res.status}`);
    const { state, attributes = {} } = await res.json();

    const title = (attributes.friendly_name ?? entity).slice(0, 40);
    const unit = attributes.unit_of_measurement;
    const value = unit ? `${state} ${unit}` : words(state);
    const kind = entity.split(".")[0];
    const canSwitch = SWITCHES.includes(kind) && !DOORS.includes(attributes.device_class) && !["unavailable", "unknown"].includes(state);
    const isOff = state === "off" || state === "closed";
    const label = kind === "cover" ? (isOff ? "Open" : "Close") : isOff ? "Switch on" : "Switch off";
    const button = { id: "toggle", label };

    /** @type {import("../../plugin-types/inkbead.d.ts").Block[]} */
    const layout = [{ type: "stat", label: title.slice(0, 24), value: value.slice(0, 12) }];
    if (canSwitch) layout.push({ type: "buttons", items: [button] });
    ctx.widget.set({ id: "entity", title, tint: state === "on" ? "yellow" : "grey", layout });

    if (cardWhen && state.toLowerCase() === cardWhen.trim().toLowerCase()) {
      ctx.activity.set({ id: "entity", template: "status", title, status: value.slice(0, 16), state: "running", icon: "house", ttl: 90, actions: canSwitch ? [button] : undefined });
    } else {
      ctx.activity.end("entity");
    }
  },

  async onAction(ctx, { action }) {
    if (action !== "toggle") return;
    const res = await ctx.fetch(address(ctx.settings, "services/homeassistant/toggle"), {
      method: "POST", headers: { Authorization, "Content-Type": "application/json" }, body: JSON.stringify({ entity_id: ctx.settings.entity }),
    });
    if (!res.ok) throw new Error(`Home Assistant answered ${res.status}`);
    await this.refresh(ctx);
  },
};
