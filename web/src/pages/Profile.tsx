import { useEffect } from "preact/hooks";
import { state } from "../lib/store";
import { Access } from "./profile/Access";
import { t } from "./profile/copy";
import { Banks } from "./profile/Banks";
import { Counting } from "./profile/Counting";
import { Devices } from "./profile/Devices";
import { Install } from "./profile/Install";
import { Limits } from "./profile/Limits";
import { PhonePayments } from "./profile/PhonePayments";
import { Summary } from "./profile/Summary";
import { You } from "./profile/You";
import "./Profile.css";

export default function Profile() {
  const data = state.value;
  // A card on Home links to one place here, such as #profile-income.
  useEffect(() => {
    const target = document.getElementById(location.hash.slice(1));
    target?.scrollIntoView();
    target?.focus({ preventScroll: true });
  }, []);
  if (!data) return null;
  const { me } = data;
  return (
    <div class="profile">
      <header class="profile-head">
        <h1>{me.name || t("title")}</h1>
        <p class="profile-muted">{me.email}</p>
      </header>
      <div class="profile-get">
        <Install />
        <Devices />
      </div>
      <Banks banks={data.banks} />
      <PhonePayments phone={data.phone} role={me.role} />
      <You me={me} />
      <Limits data={data} />
      <Summary me={me} />
      <Counting me={me} />
      <Access me={me} />
    </div>
  );
}
