import Link from "next/link";
import "./home.css";
import { listPublishedProgrammes } from "@/lib/db/content";
import ProgramCard from "@/components/learner/ProgramCard";
import { ArrowRight } from "@/components/learner/icons";

export const dynamic = "force-dynamic";

/* eslint-disable @next/next/no-img-element */

export default async function HomePage() {
  const programmes = await listPublishedProgrammes();

  return (
    <>
      {/* ---------- Hero ---------- */}
      <section className="home-section landing-page">
        <div className="landing-content">
          <span className="landing-subtitle">FREE fully funded courses</span>
          <h1 className="landing-title">Become a leader in sustainability</h1>
          <p className="landing-content-text">
            Accelerate and future proof your career in sustainability or gain the skills to advance
            your organisations sustainability initiatives, through courses developed by pan-European
            and international universities - co-funded by the EU, Swiss Confederation and a consortia
            of South Korean universities (COSS) - and supported by the United Nations Institute for
            Training &amp; Research (UNITAR)
          </p>
          <div className="r4c-landing-btn-container">
            <Link href="/programs" className="pill">
              Explore Micro-programmes
              <ArrowRight size={16} />
            </Link>
            <Link href="/courses" className="pill">
              Explore Micro-credentials
              <ArrowRight size={16} />
            </Link>
          </div>
        </div>
        <div className="landing-media">
          <img src="/assets/home/landing_img.png" alt="Learn sustainability online" className="landing-page-img" />
        </div>
      </section>

      {/* ---------- Trending micro-programmes (DB-backed) ---------- */}
      <section className="home-section trending-section">
        <span className="landing-subtitle">Discover</span>
        <h2 className="section_header">Our Trending Micro-programmes</h2>
        {programmes.length > 0 ? (
          <div className={`trending-row${programmes.length === 1 ? " single" : ""}`}>
            {programmes.map((p) => (
              <ProgramCard key={p.id} programme={p} />
            ))}
          </div>
        ) : (
          <div className="notice">No published micro-programmes yet.</div>
        )}
        <Link href="/programs" className="link_btn">
          View all Micro-programmes
          <ArrowRight size={18} />
        </Link>
      </section>

      {/* ---------- Certificates (diploma) ---------- */}
      <section className="home-section diploma-container">
        <div className="energy_technology_content">
          <span className="landing-subtitle">Earn BoostMySkills</span>
          <h2 className="energy_technology_header">
            Micro-credential and Micro-programme Certificates
          </h2>
          <p className="energy_technology_text">
            Develop and advance your expertise with our comprehensive micro-credential and
            micro-programme courses. Gain practical knowledge and skills to drive energy innovations
            and decarbonisation strategies.
          </p>
          <div className="certified_container">
            <img src="/assets/home/certified.png" alt="" className="certified_container_img" />
            <p className="certified_text">
              Developed by pan-European and international universities, co-funded by the EU, Swiss
              Confederation and a consortia of South Korean universities (COSS) - and supported by the
              United Nations Institute for Training &amp; Research (UNITAR)
            </p>
          </div>
        </div>
        <div className="energy_technology_image_container">
          <img src="/assets/home/r4c-certificate.png" alt="BoostMySkills certificate" className="energy_technology_image" />
        </div>
      </section>

      {/* ---------- Choose your option ---------- */}
      <section className="home-section options_section">
        <div className="options_headers_box">
          <span className="landing-subtitle">Expand your Knowledge with Specialised Learning Paths</span>
          <h2 className="options_header">Choose your option</h2>
          <p className="p_text_style options_text">
            Choose a micro-programme, where each micro-programme consists of 10 micro-credentials. Or
            choose one or more individual micro-credentials.
          </p>
        </div>
        <div className="options_container">
          <div className="option_container micro_option">
            <img src="/assets/home/heart.png" alt="" className="option_image" />
            <h4 className="option_title">Micro-programmes</h4>
            <p className="p_text_style option_text">
              Deepen your expertise with our comprehensive micro-programmes designed to cover a wide
              range of topics in renewable energy
            </p>
            <Link href="/programs" className="pill option_btn">View all</Link>
          </div>
          <div className="option_container">
            <img src="/assets/home/optionicon.png" alt="" className="option_image" />
            <h4 className="option_title">Micro-credentials</h4>
            <p className="p_text_style option_text">
              Boost your skill set with our targeted micro-credentials. These concise courses are
              ideal for those looking to enhance specific competencies
            </p>
            <Link href="/courses" className="pill option_btn">View all</Link>
          </div>
        </div>
      </section>

      {/* ---------- 3 simple steps ---------- */}
      <section className="home-section steps_section">
        <div className="text_box">
          <span className="landing-subtitle">How to get started?</span>
          <h4 className="steps_section_header">Get started in 3 simple steps</h4>
          <p className="p_text_style steps_text">
            Achieve your learning goals quickly by following these straight-forward steps
          </p>
        </div>
        <div className="steps_box">
          <ul className="steps_list">
            <li className="step_list_item">
              <span className="step_number">1</span>
              <div className="step_wrapper">
                <h5 className="step_header">First Step</h5>
                <p className="p_text_style step_text">
                  Create your free account and explore our diverse range of micro-programmes and
                  micro-credentials
                </p>
              </div>
            </li>
            <li className="step_list_item">
              <span className="step_number">2</span>
              <div className="step_wrapper">
                <h5 className="step_header">Second Step</h5>
                <p className="p_text_style step_text">
                  Choose the micro-programmes and/or micro-credentials that align with your goals and
                  interests.
                </p>
              </div>
            </li>
            <li className="step_list_item">
              <span className="step_number">3</span>
              <div className="step_wrapper">
                <h5 className="step_header">Third Step</h5>
                <p className="p_text_style step_text">
                  Start learning at your own pace and earn your certifications to boost your skills and
                  career prospects.
                </p>
              </div>
            </li>
          </ul>
        </div>
      </section>

      {/* ---------- Benefits ---------- */}
      <section className="home-section benefits_section">
        <div className="benefits_section_image">
          <img src="/assets/home/home-page-img.png" alt="BoostMySkills learning platform" />
        </div>
        <div className="benefits_section_content">
          <div className="benefits_section_header_wrapper">
            <span className="landing-subtitle">Certifications to boost your skills and career prospects</span>
            <h3 className="benefits_section_header">Benefits of BoostMySkills</h3>
          </div>
          <div className="benefits_box">
            <div className="benefit">
              <img src="/assets/home/star.png" alt="" className="benefit_icon" />
              <p className="p_text_style benefit_text">
                Up skill for a Greener Future: Gain in-demand sustainability expertise and become a
                leader in the green economy
              </p>
            </div>
            <div className="benefit">
              <img src="/assets/home/labelicon.png" alt="" className="benefit_icon" />
              <p className="p_text_style benefit_text">
                Flexible Learning: Learn at your own pace, anytime, anywhere with our online courses
                and resources.
              </p>
            </div>
            <div className="benefit">
              <img src="/assets/home/lightningicon.png" alt="" className="benefit_icon" />
              <p className="p_text_style benefit_text">
                Practical Skills: Apply your knowledge through real-world projects and case studies.
              </p>
            </div>
            <div className="benefit">
              <img src="/assets/home/heart_black.png" alt="" className="benefit_icon" />
              <p className="p_text_style benefit_text">
                Positive Impact: Contribute to a sustainable future by developing solutions to
                environmental challenges.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* ---------- Testimonials ---------- */}
      <section className="home-section testimonial_section">
        <h2 className="testimonial_section_header">What People Are Saying</h2>
        <div className="testimonials_container">
          {[
            {
              text: "‘‘I was amazed by the breadth of renewable energy courses offered. I highly recommend BoostMySkills to anyone passionate about creating a sustainable future’’",
              name: "Anya Petrova",
              company: "Sustainability Consultant",
            },
            {
              text: "‘‘The practical skills I gained have already helped me implement sustainable practices in my workplace’’",
              name: "Maria Gonzalez",
              company: "Renewable Energy Engineer",
            },
            {
              text: "‘‘BoostMySkills helped me discover my passion for renewable energy and sustainability and explore potential career paths’’",
              name: "David Kim",
              company: "Student",
            },
          ].map((t) => (
            <div className="testimonial" key={t.name}>
              <p className="p_text_style testimonial_text">{t.text}</p>
              <div className="client_info_wrapper">
                <div className="client_avatar_wrapper">
                  <img src="/assets/home/useravatar.png" alt="" className="client_avatar" />
                </div>
                <div className="client_info">
                  <p className="client_name">{t.name}</p>
                  <p className="client_company">{t.company}</p>
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* ---------- Partners ---------- */}
      <section className="home-section partner_section">
        <h3 className="partner_section_header">Our Partners</h3>
        <img src="/assets/home/partners.jpeg" alt="BoostMySkills partner universities and organisations" className="partner_image" />
      </section>

      {/* ---------- Funding strip ---------- */}
      <section className="projects_section">
        <div className="projects_blocks">
          <img src="/assets/home/funding-res4city.png" alt="RES4CITY - Funded by the European Union" className="project_block_image" />
          <img src="/assets/home/funding-sherlock.png" alt="SHERLOCK - Funded by the European Union" className="project_block_image" />
          <img src="/assets/home/funding-resskill.png" alt="RESSKILL - Co-funded by the European Union" className="project_block_image" />
          <img src="/assets/home/funding-streacs.png" alt="STREACS - Funded by the European Union" className="project_block_image" />
        </div>
      </section>
    </>
  );
}
