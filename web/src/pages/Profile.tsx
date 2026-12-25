import { state } from "../lib/store";
import { Access } from "./profile/Access";
import { t } from "./profile/copy";
import { Counting } from "./profile/Counting";
import { Devices } from "./profile/Devices";
import { Install } from "./profile/Install";
import { Limits } from "./profile/Limits";
import { PhonePayments } from "./profile/PhonePayments";
import { You } from "./profile/You";
import "./Profile.css";

export default function Profile() {
  const data = state.value;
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
      <PhonePayments phone={data.phone} />
      <You me={me} />
      <Limits data={data} />
      <Counting me={me} />
      <Access me={me} />
    </div>
  );
}
