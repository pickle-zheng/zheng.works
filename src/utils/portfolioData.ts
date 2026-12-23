export type Experience = {
  id: string;
  company: string;
  location: string;
  period: string;
  role: string;
  summary: string;
  about?: string;
  image: string;
  position: { x: number; z: number };
  size: { x: number; y: number; z: number };
};

export const EXPERIENCES: Experience[] = [
  {
    id: "dovetail",
    company: "Dovetail",
    location: "Sydney, Australia",
    period: "2022 – current",
    role: "Software Engineer",
    about:
      "Dovetail is the world’s leading customer insights hub, helping teams build better products.",
    summary:
      "Started my journey with Dovetail in the growth team strategising and building features to achieve our GTM goals through both qualitative and quantitative data. After moving into the core team, I moved my focus on building the next-gen AI features in Dovetail to empower our users to get to the nuggets of their vast research data at a lightning speed.",
    image: "/images/experience/DovetailExperience.png",
    position: { x: 15, z: 35 },
    size: { x: 24, y: 5, z: 16.2 }
  },
  {
    id: "propps",
    company: "Propps",
    location: "Sydney, Australia",
    period: "2021 – 2022",
    role: "Creative Engineer",
    about:
      "Propps provides a white-labelled digital offer management solution that makes it super simple for buyers to submit and agents to manage real offers for properties online.",
    summary:
      "Working in the activation/acquisition team within the broader engineering team to conceptualise and implement creative initiatives to improve customer journey thru Propps’ software and measure the success for each of them.",
    image: "/images/experience/ProppsExperience.png",
    position: { x: -15, z: 40 },
    size: { x: 24, y: 5, z: 16.2 }
  },
  {
    id: "playground",
    company: "Playground XYZ",
    location: "Sydney, Australia",
    period: "2019 – 2021",
    role: "Creative Engineer",
    about:
      "Playground XYZ is an award-winning mobile advertising startup that offers its own programmatic advertising exchange to push out customised mobile ad formats. In recent years, the company has rolled out its world's first real time stack to capture, measure and optimise Attention Time.",
    summary:
      "Working alongside the head of Innovation and CEO to conceptualise, UX research & design, prototype, pitch and build next-gen applications to grow company’s mobile advertising and attention businesses. Have successfully delivered a number of production-level products along with ground-breaking prototypes and concepts.",
    image: "/images/experience/PlaygroundExperience.png",
    position: { x: 15, z: 57.7 },
    size: { x: 24, y: 5, z: 19.2 }
  },
  {
    id: "coates",
    company: "Coates Group",
    location: "Alexandria, Australia",
    period: "2017 – 2019",
    role: "Senior Creative Designer & Front-end Developer",
    about:
      "Coates provides an end-to-end merchandising solution with its variety of digital kiosks and signage systems powered by its in-house content management software platform.",
    summary:
      "Working closely with clienteles and external creative agencies to deliver digital signage solutions from designing user journeys to briefing concepts and taking part in the software development to deliver the final products. While being responsible of reviewing & mentoring the digital production team members’ deliverables, I have also created CSS style guides and animation guidelines for the team.",
    image: "/images/experience/CoatesExperience.png",
    position: { x: -15, z: 65 },
    size: { x: 24, y: 5, z: 20 }
  },
  {
    id: "splitworks",
    company: "Split Works",
    location: "Shanghai, China",
    period: "2014 – 2017",
    role: "Senior Design & Web Developer",
    summary:
      "Design both digital & collateral for the most upcoming artists internationally. Leading the design team to produce creative pieces meeting project outcomes and reaching over 20 million people in China. Support the business development team with their brand activation proposals for the top international brands. Co-ordinate and designed visual identity and other on-site branding assets for one of Shanghai's premier music festivals over a 5-year period.",
    image: "/images/experience/SplitWorksExperience.png",
    position: { x: 15, z: 80.8 },
    size: { x: 24, y: 5, z: 20 }
  },
  {
    id: "moomoohere",
    company: "MooMooHere",
    location: "Semarang, Indonesia",
    period: "2012 – 2014",
    role: "Co-founder, Designer & Web Developer",
    about:
      "MooMooHere as a digital presence agency was founded by myself and a friend of mine that focused on providing young startups with branding & online presence solutions.",
    summary:
      "Providing clients with punctual and attentive assistance in getting their businesses online. Project-manage a small design & development team to achieve project outcomes within a specific timeframe. Creating visual identities and enhancing small businesses’ web presence which led to stronger online visibility and growth.",
    image: "/images/experience/MooMooHereExperience.png",
    position: { x: -15, z: 87 },
    size: { x: 24, y: 5, z: 17 }
  }
];

export type SectionId = "home" | "experience" | "projects" | "playground";

// yaw rotates the car around +y; the car faces -z at yaw 0 and +z at yaw π.
export const SECTIONS: {
  id: SectionId;
  label: string;
  key: string;
  x: number;
  z: number;
  yaw: number;
}[] = [
  { id: "home", label: "Home", key: "1", x: 0, z: 0, yaw: 0 },
  { id: "experience", label: "Experience", key: "2", x: 0, z: 18, yaw: Math.PI },
  { id: "projects", label: "Projects", key: "3", x: -20, z: -30, yaw: 0 },
  { id: "playground", label: "Playground", key: "4", x: -68.5, z: 15, yaw: Math.PI }
];

export const COLLECTIBLE_POSITIONS = [
  { x: 20, z: 10 },
  { x: 0, z: 60 },
  { x: 0, z: 96 },
  { x: -40, z: -62 },
  { x: -78, z: -55 },
  { x: -68, z: 72 },
  { x: 60, z: 40 },
  { x: 55, z: -70 }
];

export const GROUND_SIZE = 200;
