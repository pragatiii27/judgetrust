import { MotionConfig, motion, useScroll, useTransform } from "framer-motion";
import { HeroLight, useLight3D } from "@/components/visual/HeroLight";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { useThemeColors } from "@/hooks/useThemeColors";
import { Capabilities } from "./sections/Capabilities";
import { FinalCta, Footer } from "./sections/FinalCta";
import { Hero } from "./sections/Hero";
import { HowItWorks } from "./sections/HowItWorks";
import { LandingHeader, SectionDock } from "./sections/LandingHeader";
import { LocalFirst } from "./sections/LocalFirst";
import { Problem } from "./sections/Problem";
import { ProductPreview } from "./sections/ProductPreview";
import { ReliabilityShowcase } from "./sections/ReliabilityShowcase";
import { Workflow } from "./sections/Workflow";

/** The 3D light, fixed behind the whole page. Bright over the hero, dimmed behind the reading
 *  sections, and brighter again for the closing call to action. */
function PageLight() {
  const { scrollY, scrollYProgress } = useScroll();
  const top = useTransform(scrollY, (y) => 1 - Math.min(1, y / (window.innerHeight * 0.9)) * 0.6);
  const end = useTransform(scrollYProgress, [0.86, 1], [0, 0.95]);
  const opacity = useTransform([top, end], ([a, b]: number[]) => Math.max(a, b));
  return (
    <motion.div className="fixed inset-0 -z-10" style={{ opacity }}>
      <HeroLight layout="page" />
    </motion.div>
  );
}

/** Thin bar along the top edge showing how far down the page you are. */
function ScrollProgress() {
  const { scrollYProgress } = useScroll();
  return (
    <motion.div
      aria-hidden="true"
      className="fixed inset-x-0 top-0 z-50 h-0.5 origin-left bg-accent shadow-[0_0_12px_var(--accent)]"
      style={{ scaleX: scrollYProgress }}
    />
  );
}

export default function LandingPage() {
  const reduced = useReducedMotion();
  const { isDark } = useThemeColors();
  const { use3d } = useLight3D();
  // In dark mode the whole page flies through one 3D scene. In light mode the light stays in the
  // (always dark) hero and closing sections, so the reading sections keep a plain light background.
  const pageLight = isDark && use3d;

  return (
    <MotionConfig reducedMotion={reduced ? "always" : "user"}>
      <div className="relative min-h-full overflow-x-clip">
        {pageLight && <PageLight />}
        {!reduced && <ScrollProgress />}
        <LandingHeader />
        <SectionDock />
        <main>
          <Hero pageLight={pageLight} />
          <Problem />
          <HowItWorks />
          <Capabilities />
          <ReliabilityShowcase />
          <Workflow />
          <ProductPreview />
          <LocalFirst />
          <FinalCta pageLight={pageLight} />
        </main>
        <Footer />
      </div>
    </MotionConfig>
  );
}
