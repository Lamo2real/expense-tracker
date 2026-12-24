import { expect, it } from "vitest";
import { rememberBrand, type Service } from "../../data/services";
import { companyNamed, groupCompanies, joinLive, serviceFor } from "./companies";

it("fills in the company only when the whole name matches", () => {
  expect(companyNamed(" netflix ", [])?.id).toBe("netflix");
  expect(companyNamed("disney plus", [])?.id).toBe("disneyplus");
  expect(companyNamed("Netf", [])).toBeUndefined();
  expect(companyNamed("burger", ["food"])).toBeUndefined();
  expect(companyNamed("", [])).toBeUndefined();
});

it("keeps the company while its name is still there", () => {
  expect(serviceFor("Netflix mamma", "netflix", [])).toBe("netflix");
  expect(serviceFor("Veckopeng", "netflix", [])).toBeNull();
  rememberBrand({ id: "app:77", name: "Zzyzx Taxi", category: "transport" });
  expect(serviceFor("zzyzx taxi hem", "app:77", [])).toBe("app:77");
  expect(serviceFor("zzyzx", "app:77", [])).toBeNull();
});

it("shows the best hits first, then a few of each category", () => {
  const make = (category: Service["category"], count: number) =>
    Array.from({ length: count }, (_, i): Service => ({ id: `${category}${i}`, name: "", aliases: [], category, rank: 0 }));
  const groups = groupCompanies([...make("food", 14), ...make("transport", 2)]);
  expect(groups.map((g) => [g.category, g.companies.length])).toEqual([[null, 6], ["food", 6], ["transport", 2]]);
  expect(groupCompanies([])).toEqual([]);
});

it("puts a live company first only when it alone has the typed name", () => {
  const make = (id: string, name: string): Service => ({ id, name, aliases: [], category: "other", rank: 0 });
  const [planet, plant, other] = [make("planet", "Planet Zoo"), make("app:1", "PlantNet"), make("app:2", "PlantIn")];
  expect(joinLive("plantnet", [planet], [other, plant])).toEqual({ found: [plant, planet], live: [other] });
  expect(joinLive("plant", [planet], [other, plant])).toEqual({ found: [planet], live: [other, plant] });
  const known = make("plantnet", "PlantNet");
  expect(joinLive("plantnet", [known], [plant])).toEqual({ found: [known], live: [plant] });
});
