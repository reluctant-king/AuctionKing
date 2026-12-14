export const DEFAULT_PURSE = 5000;
export const DEFAULT_BASE = 1000;

export const seedPlayers = (count = 12) => {
  const roles = ["Batsman", "Bowler", "All-Rounder", "Wicket-Keeper"];
  const names = [
    "Virat Sharma","Arjun Nair","Rohan Verma","Karthik Menon","Devansh Patel","Siddharth Rao",
    "Nikhil Das","Kabir Khan","Pranav Joshi","Aditya Pillai","Harsha Reddy","Zayd Siddiqui",
    "Ishaan Kulkarni","Manav Singh","Rehan Ali","Aarav Mehta"
  ];
  return Array.from({ length: count }, (_, i) => {
    const n = i + 1;
    return {
      id: `p-${n}`,
      number: n,
      name: names[i] || `Player #${n}`,
      role: roles[i % roles.length],
      place: "",
      mobile: "",
      basePrice: DEFAULT_BASE,
      photo: "", // data URL or URL; connected to number
      status: "available", // available | sold | unsold
      soldTo: null,
      soldAmount: 0,
    };
  });
};

export const seedTeams = (count = 8, purse = DEFAULT_PURSE) =>
  Array.from({ length: count }, (_, i) => ({
    id: `t-${i + 1}`,
    name: `Team ${i + 1}`,
    budget: purse,
    balance: purse,
    logo: "",
    color: ["#F2B632","#7DD3C7","#F7A6A1","#9AD1A3","#F7D06A","#B9A7F5","#7FB7FF","#F2B8D8"][i % 8],
  }));
