import { useEffect, useRef, useState } from 'react';
import { ResponsiveContainer } from 'recharts';

/**
 * Delays mounting Recharts ResponsiveContainer until the wrapper has non-zero
 * laid-out dimensions, preventing "width(-1) and height(-1)" console warnings.
 */
const SafeChartContainer = ({ height = 256, children, className = '' }) => {
  const containerRef = useRef(null);
  const [size, setSize] = useState({ width: 0, height: 0 });

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const measure = () => {
      const rect = el.getBoundingClientRect();
      const w = Math.floor(rect.width);
      const h = Math.floor(rect.height);
      if (w > 0 && h > 0) {
        setSize(prev => (prev.width === w && prev.height === h ? prev : { width: w, height: h }));
      }
    };

    measure();

    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(measure);
      observer.observe(el);
      return () => observer.disconnect();
    }

    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  return (
    <div
      ref={containerRef}
      className={`w-full min-w-0 ${className}`}
      style={{ height, minHeight: height }}
    >
      {size.width > 0 && size.height > 0 && (
        <ResponsiveContainer width={size.width} height={size.height}>
          {children}
        </ResponsiveContainer>
      )}
    </div>
  );
};

export default SafeChartContainer;
